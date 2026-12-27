/**
 * Minimal reverse proxy for Bun 1.4.4 (single file, no packages).
 * The path after the first slash is the complete target URL.
 * Example: http://localhost/https://example.com/api?x=1
 * Optional timeout override: PROXY_TIMEOUT_MS=30000 bun run proxy.ts
 */
import { lookup } from "node:dns/promises";
import { randomUUID, timingSafeEqual } from "node:crypto";

export const hopByHop = new Set([
  "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
  "proxy-connection", "te", "trailer", "transfer-encoding", "upgrade",
]);
export const UPSTREAM_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_PARALLEL_CONNECTIONS = 4;

export function getUpstreamTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  const value = env.PROXY_TIMEOUT_MS;
  if (!value || !/^\d+$/.test(value)) return UPSTREAM_TIMEOUT_MS;
  const milliseconds = Number(value);
  return Number.isSafeInteger(milliseconds) && milliseconds > 0 ? milliseconds : UPSTREAM_TIMEOUT_MS;
}

export function getListenPort(env: Record<string, string | undefined> = process.env): number {
  const value = env.PORT;
  if (!value || !/^\d+$/.test(value)) return 1064;
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65_535 ? port : 1064;
}

export function getMaxParallelRequests(env: Record<string, string | undefined> = process.env): number {
  const value = env.MAX_PARALLEL_CONNECTIONS;
  if (!value || !/^\d+$/.test(value)) return DEFAULT_MAX_PARALLEL_CONNECTIONS;
  const count = Number(value);
  return Number.isSafeInteger(count) && count > 0 ? count : DEFAULT_MAX_PARALLEL_CONNECTIONS;
}

export function createRequestLimiter(maxParallel: number): { acquire: () => (() => void) | null } {
  let active = 0;
  return {
    acquire() {
      if (active >= maxParallel) return null;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
}

const requestLimiter = createRequestLimiter(getMaxParallelRequests());

const sensitiveName = /(authorization|cookie|token|secret|api[-_]?key|password|credential)/i;

function redactHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of headers) {
    result[name] = sensitiveName.test(name) ? "[REDACTED]" : value;
  }
  return result;
}

function redactTargetUrl(target: URL | null): string | null {
  if (!target) return null;
  const safeTarget = new URL(target);
  for (const key of safeTarget.searchParams.keys()) {
    if (sensitiveName.test(key)) safeTarget.searchParams.set(key, "[REDACTED]");
  }
  return safeTarget.toString();
}

export interface RequestLogInput {
  datetime: Date;
  requestId: string;
  request: Request;
  target: URL | null;
  remoteIp: string | null;
  durationMs: number;
  responseStatus: number;
  responseHeaders: Headers;
  outcome: "upstream" | "invalid_target" | "overloaded" | "upstream_error" | "admin";
  errorType?: string;
}

export function createRequestLogStore(maxLines = 1_000): { append: (line: string) => void; read: () => string } {
  const lines: string[] = [];
  const limit = Number.isSafeInteger(maxLines) && maxLines > 0 ? maxLines : 1_000;
  return {
    append(line) {
      lines.push(line);
      if (lines.length > limit) lines.splice(0, lines.length - limit);
    },
    read() {
      return lines.length ? `${lines.join("\n")}\n` : "";
    },
  };
}

const requestLogStore = createRequestLogStore();

function basicCredentialsMatch(header: string | null, username: string, password: string): boolean {
  const match = header?.match(/^Basic\s+([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) return false;
  let decoded: string;
  try {
    decoded = Buffer.from(match[1], "base64").toString("utf8");
  } catch {
    return false;
  }
  const separator = decoded.indexOf(":");
  if (separator < 0) return false;
  const suppliedUser = Buffer.from(decoded.slice(0, separator));
  const suppliedPassword = Buffer.from(decoded.slice(separator + 1));
  const expectedUser = Buffer.from(username);
  const expectedPassword = Buffer.from(password);
  const userSize = Math.max(suppliedUser.length, expectedUser.length, 1);
  const passwordSize = Math.max(suppliedPassword.length, expectedPassword.length, 1);
  const pad = (value: Buffer, size: number) => {
    const padded = Buffer.alloc(size);
    value.copy(padded);
    return padded;
  };
  const userEqual = timingSafeEqual(pad(suppliedUser, userSize), pad(expectedUser, userSize)) && suppliedUser.length === expectedUser.length;
  const passwordEqual = timingSafeEqual(pad(suppliedPassword, passwordSize), pad(expectedPassword, passwordSize)) && suppliedPassword.length === expectedPassword.length;
  return userEqual && passwordEqual;
}

export async function handleAdminLogsRequest(
  request: Request,
  store: { read: () => string },
  env: Record<string, string | undefined> = process.env,
): Promise<Response> {
  const username = env.ADMIN_USER;
  const password = env.ADMIN_PASSWORD;
  if (!username || !password) return new Response("Not Found", { status: 404 });
  if (!basicCredentialsMatch(request.headers.get("authorization"), username, password)) {
    return new Response("Unauthorized", {
      status: 401,
      headers: { "www-authenticate": 'Basic realm="Proxy logs", charset="UTF-8"' },
    });
  }
  if (request.method !== "GET") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET" } });
  }
  return new Response(store.read(), {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-disposition": 'inline; filename="logs.jsonl"',
    },
  });
}

export function createRequestLogRecord(input: RequestLogInput) {
  const forwardedClientIp = input.request.headers.get("cf-connecting-ip");
  return {
    datetime: input.datetime.toISOString(),
    requestId: input.requestId,
    originIp: input.remoteIp,
    forwardedClientIp,
    targetUrl: redactTargetUrl(input.target),
    targetHost: input.target?.host ?? null,
    durationMs: Math.round(input.durationMs * 1000) / 1000,
    method: input.request.method,
    requestHeaders: redactHeaders(input.request.headers),
    responseHeaders: redactHeaders(input.responseHeaders),
    responseStatus: input.responseStatus,
    outcome: input.outcome,
    ...(input.errorType ? { errorType: input.errorType } : {}),
  };
}

/** Extract the complete target URL from the incoming request path. */
export function targetFromRequest(request: Request): URL {
  const incoming = new URL(request.url);
  const targetText = incoming.pathname.slice(1) + incoming.search;
  if (!targetText) throw new Error("Target URL is missing from request path");
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(targetText)?.[1]?.toLowerCase();
  if (scheme && scheme !== "http" && scheme !== "https") throw new Error("Target must use http or https");
  const hasHttpProtocol = /^https?:\/\//i.test(targetText);
  const target = new URL(hasHttpProtocol ? targetText : `https://${targetText}`);
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error("Target must use http or https");
  }
  if (target.username || target.password) throw new Error("Target URL credentials are not allowed");
  return target;
}

function isPrivateIPv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19));
}

function isPrivateIPv6(address: string): boolean {
  const ip = address.toLowerCase().split("%", 1)[0];
  return ip === "::" || ip === "::1" || ip.startsWith("fc") || ip.startsWith("fd") ||
    /^fe[89ab]/.test(ip) || ip.startsWith("ff") || ip.startsWith("::ffff:127.") ||
    ip.startsWith("::ffff:10.") || ip.startsWith("::ffff:192.168.") ||
    /^::ffff:172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

/** Reject local/private destinations, including hostnames resolving to them. */
export async function verifyTarget(target: URL): Promise<void> {
  if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("Only HTTP(S) targets are allowed");
  if (target.username || target.password) throw new Error("Target URL credentials are not allowed");
  const hostname = target.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local")) {
    throw new Error("Local targets are not allowed");
  }
  if (/^\d+(?:\.\d+){3}$/.test(hostname) && isPrivateIPv4(hostname)) {
    throw new Error("Private IP targets are not allowed");
  }
  if (hostname.includes(":") && isPrivateIPv6(hostname)) {
    throw new Error("Private IP targets are not allowed");
  }
  // Resolve before forwarding so hostnames cannot trivially bypass the IP checks.
  const addresses = await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address, family }) =>
    family === 4 ? isPrivateIPv4(address) : isPrivateIPv6(address))) {
    throw new Error("Target resolves to a private or non-routable IP");
  }
}

export function forwardedRequestInit(request: Request): RequestInit {
  const headers = new Headers(request.headers);
  // Host/framing headers describe the client connection, not the upstream one.
  headers.delete("host");
  for (const name of hopByHop) headers.delete(name);
  // RFC 9110 allows Connection to nominate additional hop-by-hop fields.
  for (const name of request.headers.get("connection")?.split(",") ?? []) {
    headers.delete(name.trim());
  }
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: "manual",
    signal: AbortSignal.timeout(getUpstreamTimeoutMs()),
  };
}

export function proxyResponse(response: Response, onComplete?: () => void): Response {
  const headers = forwardedResponseHeaders(response.headers);
  if (!response.body) {
    onComplete?.();
    return new Response(null, { status: response.status, statusText: response.statusText, headers });
  }
  if (!onComplete) {
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  const reader = response.body.getReader();
  let completed = false;
  const complete = () => {
    if (completed) return;
    completed = true;
    onComplete();
  };
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await reader.read();
        if (result.done) {
          controller.close();
          complete();
        } else {
          controller.enqueue(result.value);
        }
      } catch (error) {
        controller.error(error);
        complete();
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } finally {
        complete();
      }
    },
  });
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

export function forwardedResponseHeaders(source: Headers): Headers {
  const headers = new Headers(source);
  for (const name of hopByHop) headers.delete(name);
  for (const name of source.get("connection")?.split(",") ?? []) {
    headers.delete(name.trim());
  }
  headers.delete("content-length");
  return headers;
}

export async function handleProxyRequest(request: Request, remoteIp: string | null = null): Promise<Response> {
  const startedAt = performance.now();
  const datetime = new Date();
  const requestId = randomUUID();
  let target: URL | null = null;
  let logged = false;
  const log = (status: number, responseHeaders: Headers, outcome: RequestLogInput["outcome"], errorType?: string) => {
    if (logged) return;
    logged = true;
    const line = JSON.stringify(createRequestLogRecord({
      datetime,
      requestId,
      request,
      target,
      remoteIp,
      durationMs: performance.now() - startedAt,
      responseStatus: status,
      responseHeaders,
      outcome,
      errorType,
    }));
    requestLogStore.append(line);
    console.log(line);
  };

  const incomingPath = new URL(request.url).pathname;
  if (incomingPath === "/up") {
    return new Response("OK", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  if (incomingPath === "/admin/logs.jsonl") {
    const response = await handleAdminLogsRequest(request, requestLogStore);
    log(response.status, response.headers, "admin");
    return response;
  }

  const release = requestLimiter.acquire();
  if (!release) {
    const response = new Response("Too many concurrent requests", { status: 503, headers: { "retry-after": "1" } });
    log(response.status, response.headers, "overloaded");
    return response;
  }
  try {
    target = targetFromRequest(request);
    await verifyTarget(target);
  } catch (error) {
    release();
    const isRootRequest = new URL(request.url).pathname === "/";
    const response = isRootRequest
      ? new Response("Not Found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } })
      : new Response(error instanceof Error ? error.message : "Invalid target", { status: 400 });
    log(response.status, response.headers, "invalid_target", error instanceof Error ? error.name : "Error");
    return response;
  }
  try {
    const upstreamResponse = await fetch(target, forwardedRequestInit(request));
    return proxyResponse(upstreamResponse, () => {
      release();
      log(upstreamResponse.status, forwardedResponseHeaders(upstreamResponse.headers), "upstream");
    });
  } catch (error) {
    release();
    const response = new Response("Bad Gateway", { status: 502 });
    log(response.status, response.headers, "upstream_error", error instanceof Error ? error.name : "Error");
    return response;
  }
}

if (import.meta.main) {
  const server = Bun.serve({
    hostname: "0.0.0.0",
    port: getListenPort(),
    fetch(request, server) {
      return handleProxyRequest(request, server.requestIP(request)?.address ?? null);
    },
  });
  console.log(`Proxy escutando em http://${server.hostname}:${server.port}`);
}
