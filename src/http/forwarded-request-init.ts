import { getUpstreamTimeoutMs } from "../config/get-upstream-timeout-ms";
import { endToEndHeaders } from "./end-to-end-headers";

export function forwardedRequestInit(
  request: Request,
  timeoutMs = getUpstreamTimeoutMs(),
): RequestInit {
  const headers = endToEndHeaders(request.headers);
  headers.delete("host");
  return {
    method: request.method,
    headers,
    body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  };
}
