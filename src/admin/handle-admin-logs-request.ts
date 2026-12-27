import { basicCredentialsMatch } from "./basic-credentials-match";

export async function handleAdminLogsRequest(
  request: Request,
  store: { read: () => string | Promise<string> },
  env: NodeJS.ProcessEnv = process.env,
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
  return new Response(await store.read(), {
    status: 200,
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-disposition": 'inline; filename="logs.jsonl"',
    },
  });
}
