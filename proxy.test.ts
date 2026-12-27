import { describe, expect, mock, test } from "bun:test";
import { createProxyHandler, handleProxyRequest, startProxy } from "./proxy";

const env = { ADMIN_USER: "operator", ADMIN_PASSWORD: "secret", MAX_PARALLEL_CONNECTIONS: "1" };
const authorization = `Basic ${btoa("operator:secret")}`;
const lookup = () => Promise.resolve([{ address: "1.1.1.1", family: 4 }]);
const url = "http://proxy.test/upstream.example/path?x=1";
const admin = "http://proxy.test/admin/logs.jsonl";

describe("proxy routing", () => {
  test("the default handler responds to health checks", async () => {
    const response = await handleProxyRequest(new Request("http://proxy.test/up"));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/plain");
    expect(await response.text()).toBe("OK");
  });

  test("the root returns a generic 404 and malformed targets return 400", async () => {
    const lines: string[] = [];
    const fetchUpstream = mock(() => Promise.resolve(new Response("unexpected")));
    const handler = createProxyHandler({
      env,
      fetchUpstream,
      writeLog: (line) => lines.push(line),
    });
    const root = await handler(new Request("http://proxy.test/"), "192.0.2.8");
    expect(root.status).toBe(404);
    expect(root.headers.get("content-type")).toContain("text/plain");
    expect(await root.text()).toBe("Not Found");
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      originIp: "192.0.2.8",
      targetUrl: null,
      targetHost: null,
      responseStatus: 404,
      outcome: "invalid_target",
      errorType: "Error",
    });
    const invalid = await handler(new Request("http://proxy.test/ftp://example.com"));
    expect(invalid.status).toBe(400);
    expect(await invalid.text()).toContain("http or https");
    expect(fetchUpstream).not.toHaveBeenCalled();
    expect(lines).toHaveLength(2);
  });

  test("rejects private DNS answers before forwarding and releases the request slot", async () => {
    const lines: string[] = [];
    const fetchUpstream = mock(() => Promise.resolve(new Response(null, { status: 204 })));
    const handler = createProxyHandler({
      env,
      fetchUpstream,
      writeLog: (line) => lines.push(line),
      lookup: () => Promise.resolve([{ address: "192.168.0.2", family: 4 }]),
    });
    const blocked = await handler(new Request(url));
    expect(blocked.status).toBe(400);
    expect(fetchUpstream).not.toHaveBeenCalled();
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      outcome: "invalid_target",
      targetHost: "upstream.example",
      responseStatus: 400,
    });
    const allowed = await handler(new Request("http://proxy.test/1.1.1.1"));
    expect(allowed.status).toBe(204);
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
    expect(lines).toHaveLength(2);
  });

  test("maps upstream failures to 502, logs the error type and frees capacity", async () => {
    const lines: string[] = [];
    const handler = createProxyHandler({
      env,
      lookup,
      writeLog: (line) => lines.push(line),
      fetchUpstream: () => Promise.reject(new TypeError("upstream details")),
    });
    for (let n = 0; n < 2; n++) {
      const response = await handler(new Request(url));
      expect(response.status).toBe(502);
      expect(await response.text()).toBe("Bad Gateway");
    }
    expect(lines).toHaveLength(2);
    expect(lines.join("")).not.toContain("upstream details");
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      outcome: "upstream_error",
      errorType: "TypeError",
      responseStatus: 502,
    });
  });

  test("holds capacity until cancellation while health and admin routes stay available", async () => {
    const lines: string[] = [];
    const fetchUpstream = mock(() =>
      Promise.resolve(new Response(new ReadableStream<Uint8Array>())),
    );
    const handler = createProxyHandler({
      env,
      lookup,
      fetchUpstream,
      writeLog: (line) => lines.push(line),
    });
    const first = await handler(new Request(url));
    expect(first.status).toBe(200);
    expect(lines).toHaveLength(0);

    const busy = await handler(new Request(url));
    expect(busy.status).toBe(503);
    expect(busy.headers.get("retry-after")).toBe("1");
    expect(await busy.text()).toBe("Too many concurrent requests");
    expect((await handler(new Request("http://proxy.test/up"))).status).toBe(200);
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({ outcome: "overloaded" });

    const logs = await handler(new Request(admin, { headers: { authorization } }));
    expect(await logs.text()).toBe(`${lines[0]}\n`);
    expect(JSON.parse(lines[1] ?? "")).toMatchObject({
      outcome: "admin",
      requestHeaders: { authorization: "[REDACTED]" },
    });
    expect(fetchUpstream).toHaveBeenCalledTimes(1);
    await first.body?.cancel();
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[2] ?? "")).toMatchObject({ outcome: "upstream" });
    const next = await handler(new Request(url));
    expect(next.status).toBe(200);
    await next.body?.cancel();
    expect(lines).toHaveLength(4);
  });
});

test("serves HTTP, forwards a request and returns the redacted log via the admin route", async () => {
  const listen = { hostname: "127.0.0.1", port: 0 };
  using upstream = Bun.serve({
    ...listen,
    async fetch(request) {
      const target = new URL(request.url);
      return Response.json(
        { path: target.pathname, query: target.search, body: await request.text() },
        {
          status: 201,
          headers: {
            "x-method": request.method,
            "x-request-id": request.headers.get("x-request-id") ?? "",
            "set-cookie": "session=private",
          },
        },
      );
    },
  });
  const lines: string[] = [];
  const handler = createProxyHandler({
    env,
    lookup,
    writeLog: (line) => lines.push(line),
    fetchUpstream(target, init) {
      // Keep the transport on loopback while exercising normal URL and DNS validation.
      return fetch(new URL(target.pathname + target.search, upstream.url), init);
    },
  });
  using proxy = startProxy({ ...listen, handler });
  const result = await fetch(new URL("/upstream.example/messages?token=private", proxy.url), {
    method: "POST",
    headers: { "x-request-id": "123" },
    body: "hello",
  });
  expect(result.status).toBe(201);
  expect(result.headers.get("x-method")).toBe("POST");
  expect(result.headers.get("x-request-id")).toBe("123");
  expect(await result.json()).toEqual({
    path: "/messages",
    query: "?token=private",
    body: "hello",
  });
  expect(lines).toHaveLength(1);

  const logs = await fetch(new URL("/admin/logs.jsonl", proxy.url), { headers: { authorization } });
  expect(logs.status).toBe(200);
  const text = await logs.text();
  expect(text).toBe(`${lines[0]}\n`);
  expect(text).not.toContain("private");
  expect(JSON.parse(text)).toMatchObject({
    outcome: "upstream",
    originIp: "127.0.0.1",
    responseStatus: 201,
    targetUrl: "https://upstream.example/messages?token=%5BREDACTED%5D",
    responseHeaders: { "set-cookie": "[REDACTED]" },
  });
});
