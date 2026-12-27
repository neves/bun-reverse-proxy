import { redactHeaders } from "./redact-headers";
import { redactTargetUrl } from "./redact-target-url";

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
