import { getListenPort } from "./config/get-listen-port";
import { createProxyHandler } from "./create-proxy-handler";

export function startProxy({
  hostname = "0.0.0.0",
  port = getListenPort(),
  handler = createProxyHandler(),
}) {
  const server = Bun.serve({
    hostname,
    port,
    fetch(request, server) {
      return handler(request, server.requestIP(request)?.address ?? null);
    },
  });
  console.log(`Proxy escutando em http://${server.hostname}:${server.port}`);
  return server;
}
