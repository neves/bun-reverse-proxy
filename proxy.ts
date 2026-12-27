import { createProxyHandler } from "./src/create-proxy-handler";
import { startProxy } from "./src/start-proxy";

export { createProxyHandler, startProxy };
export { handleAdminLogsRequest } from "./src/admin/handle-admin-logs-request";
export { getListenPort } from "./src/config/get-listen-port";
export {
  DEFAULT_MAX_PARALLEL_CONNECTIONS,
  getMaxParallelRequests,
} from "./src/config/get-max-parallel-requests";
export { UPSTREAM_TIMEOUT_MS, getUpstreamTimeoutMs } from "./src/config/get-upstream-timeout-ms";
export { createRequestLimiter } from "./src/create-request-limiter";
export { hopByHop } from "./src/http/end-to-end-headers";
export { forwardedRequestInit } from "./src/http/forwarded-request-init";
export { forwardedResponseHeaders } from "./src/http/forwarded-response-headers";
export { proxyResponse } from "./src/http/proxy-response";
export {
  createRequestLogRecord,
  type RequestLogInput,
} from "./src/logging/create-request-log-record";
export { createRequestLogStore } from "./src/logging/create-request-log-store";
export { targetFromRequest } from "./src/targets/target-from-request";
export { verifyTarget } from "./src/targets/verify-target";

export const handleProxyRequest = createProxyHandler();

if (import.meta.main) startProxy({ handler: handleProxyRequest });
