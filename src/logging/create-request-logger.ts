import { randomUUID } from "node:crypto";
import { createRequestLogRecord, type RequestLogInput } from "./create-request-log-record";

export function createRequestLogger(
  request: Request,
  remoteIp: string | null,
  store: { append: (line: string) => void },
  writeLog: (line: string) => void,
) {
  const startedAt = performance.now();
  const datetime = new Date();
  const requestId = randomUUID();

  return (
    response: Pick<Response, "status" | "headers">,
    outcome: RequestLogInput["outcome"],
    target: URL | null = null,
    errorType?: string,
  ) => {
    const record = createRequestLogRecord({
      datetime,
      requestId,
      request,
      target,
      remoteIp,
      durationMs: performance.now() - startedAt,
      responseStatus: response.status,
      responseHeaders: response.headers,
      outcome,
      errorType,
    });
    const line = JSON.stringify(record);
    store.append(line);
    writeLog(line);
  };
}
