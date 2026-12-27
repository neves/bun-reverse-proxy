import { handleAdminLogsRequest } from "./admin/handle-admin-logs-request";
import { getMaxParallelRequests } from "./config/get-max-parallel-requests";
import { getUpstreamTimeoutMs } from "./config/get-upstream-timeout-ms";
import { createRequestLimiter } from "./create-request-limiter";
import { forwardedRequestInit } from "./http/forwarded-request-init";
import { proxyResponse } from "./http/proxy-response";
import { createRequestLogger } from "./logging/create-request-logger";
import { createRequestLogStore } from "./logging/create-request-log-store";
import { targetFromRequest } from "./targets/target-from-request";
import { verifyTarget, type Lookup } from "./targets/verify-target";

const textHeaders = { "content-type": "text/plain; charset=utf-8" };

interface ProxyOptions {
  env?: NodeJS.ProcessEnv;
  lookup?: Lookup;
  fetchUpstream?: (url: URL, init: RequestInit) => Promise<Response>;
  writeLog?: (line: string) => void;
}

/** Each proxy instance has its own concurrency limit and admin log. */
export function createProxyHandler({
  env = process.env,
  lookup,
  fetchUpstream = fetch,
  writeLog = console.log,
}: ProxyOptions = {}) {
  const limiter = createRequestLimiter(getMaxParallelRequests(env));
  const store = createRequestLogStore();

  return async (request: Request, remoteIp: string | null = null): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === "/up") return new Response("OK", { headers: textHeaders });

    const log = createRequestLogger(request, remoteIp, store, writeLog);
    if (path === "/admin/logs.jsonl") {
      const response = await handleAdminLogsRequest(request, store, env);
      log(response, "admin");
      return response;
    }

    const release = limiter.acquire();
    if (!release) {
      const response = new Response("Too many concurrent requests", {
        status: 503,
        headers: { "retry-after": "1" },
      });
      log(response, "overloaded");
      return response;
    }

    let target: URL | null = null;
    try {
      target = targetFromRequest(request);
      await verifyTarget(target, lookup);
    } catch (error) {
      release();
      const response =
        path === "/"
          ? new Response("Not Found", { status: 404, headers: textHeaders })
          : new Response(error instanceof Error ? error.message : "Invalid target", {
              status: 400,
            });
      log(response, "invalid_target", target, error instanceof Error ? error.name : "Error");
      return response;
    }

    try {
      const upstream = await fetchUpstream(
        target,
        forwardedRequestInit(request, getUpstreamTimeoutMs(env)),
      );
      return proxyResponse(upstream, (headers) => {
        release();
        log({ status: upstream.status, headers }, "upstream", target);
      });
    } catch (error) {
      release();
      const response = new Response("Bad Gateway", { status: 502 });
      log(response, "upstream_error", target, error instanceof Error ? error.name : "Error");
      return response;
    }
  };
}
