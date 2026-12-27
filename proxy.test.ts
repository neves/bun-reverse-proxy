import { describe, expect, mock, test } from "bun:test";
import {
  forwardedRequestInit,
  proxyResponse,
  targetFromRequest,
  UPSTREAM_TIMEOUT_MS,
  getUpstreamTimeoutMs,
  getListenPort,
  getMaxParallelRequests,
  createRequestLimiter,
  createRequestLogRecord,
  verifyTarget,
  handleProxyRequest,
  createRequestLogStore,
  handleAdminLogsRequest,
} from "./proxy";

describe("target extraction", () => {
  test("uses HTTPS by default and retains path and query", () => {
    const target = targetFromRequest(new Request("http://proxy.test/example.com/a/b?x=1&y=two"));
    expect(target.href).toBe("https://example.com/a/b?x=1&y=two");
  });

  test("accepts explicit HTTP and HTTPS targets", () => {
    expect(targetFromRequest(new Request("http://proxy.test/http://example.com/x")).href)
      .toBe("http://example.com/x");
    expect(targetFromRequest(new Request("http://proxy.test/https://example.com/x")).href)
      .toBe("https://example.com/x");
  });

  test("rejects an empty target, malformed URL, unsupported protocol and URL credentials", () => {
    expect(() => targetFromRequest(new Request("http://proxy.test/"))).toThrow();
    expect(() => targetFromRequest(new Request("http://proxy.test/https://%zz"))).toThrow();
    expect(() => targetFromRequest(new Request("http://proxy.test/ftp://example.com/a"))).toThrow();
    expect(() => targetFromRequest(new Request("http://proxy.test/https://user:pass@example.com/"))).toThrow();
  });
});

describe("root response", () => {
  test("returns a generic 404 without identifying the service", async () => {
    const originalLog = console.log;
    console.log = () => {};
    try {
      const response = await handleProxyRequest(new Request("http://proxy.test/"), "192.0.2.8");
      expect(response.status).toBe(404);
      expect(await response.text()).toBe("Not Found");
      expect(response.headers.get("content-type")).toContain("text/plain");
    } finally {
      console.log = originalLog;
    }
  });
});

describe("health check", () => {
  test("returns HTTP 200 and does not log or forward the request", async () => {
    const originalLog = console.log;
    const log = mock(() => {});
    console.log = log;
    try {
      const response = await handleProxyRequest(new Request("http://proxy.test/up"), "192.0.2.8");
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("OK");
      expect(response.headers.get("content-type")).toContain("text/plain");
      expect(log).not.toHaveBeenCalled();
    } finally {
      console.log = originalLog;
    }
  });
});

describe("request forwarding", () => {
  test("preserves method, body and end-to-end headers while dropping connection headers", async () => {
    const request = new Request("http://proxy.test/https://example.com/submit", {
      method: "PATCH",
      headers: {
        "content-type": "text/plain",
        "x-request-id": "abc",
        connection: "keep-alive, x-hop-extra",
        "x-hop-extra": "remove-me",
        host: "proxy.test",
      },
      body: "payload",
    });
    const init = forwardedRequestInit(request);
    expect(init.method).toBe("PATCH");
    expect(await new Response(init.body).text()).toBe("payload");
    const headers = new Headers(init.headers);
    expect(headers.get("x-request-id")).toBe("abc");
    expect(headers.has("connection")).toBe(false);
    expect(headers.has("x-hop-extra")).toBe(false);
    expect(headers.has("host")).toBe(false);
  });

  test("does not attach a body to GET or HEAD requests", () => {
    expect(forwardedRequestInit(new Request("http://proxy.test/x")).body).toBeUndefined();
    expect(forwardedRequestInit(new Request("http://proxy.test/x", { method: "HEAD" })).body).toBeUndefined();
  });

  test("sets a 15-second upstream timeout", () => {
    const init = forwardedRequestInit(new Request("http://proxy.test/x"));
    expect(UPSTREAM_TIMEOUT_MS).toBe(15_000);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
  });

  test("reads an override from PROXY_TIMEOUT_MS and falls back for invalid values", () => {
    expect(getUpstreamTimeoutMs({ PROXY_TIMEOUT_MS: "2500" })).toBe(2_500);
    expect(getUpstreamTimeoutMs({ PROXY_TIMEOUT_MS: "invalid" })).toBe(15_000);
    expect(getUpstreamTimeoutMs({ PROXY_TIMEOUT_MS: "0" })).toBe(15_000);
    expect(getUpstreamTimeoutMs({})).toBe(15_000);
  });

  test("preserves response status, body and end-to-end headers but removes framing headers", async () => {
    const result = proxyResponse(new Response("answer", {
      status: 201,
      headers: {
        "content-type": "text/plain",
        "x-upstream": "ok",
        connection: "keep-alive",
        "transfer-encoding": "chunked",
      },
    }));
    expect(result.status).toBe(201);
    expect(await result.text()).toBe("answer");
    expect(result.headers.get("x-upstream")).toBe("ok");
    expect(result.headers.has("connection")).toBe(false);
    expect(result.headers.has("transfer-encoding")).toBe(false);
    expect(result.headers.has("content-length")).toBe(false);
  });
});

describe("listen port configuration", () => {
  test("uses PORT when valid and defaults to port 1064 otherwise", () => {
    expect(getListenPort({ PORT: "8080" })).toBe(8080);
    expect(getListenPort({})).toBe(1064);
    expect(getListenPort({ PORT: "0" })).toBe(1064);
    expect(getListenPort({ PORT: "65536" })).toBe(1064);
    expect(getListenPort({ PORT: "abc" })).toBe(1064);
  });
});

describe("parallel request limit", () => {
  test("defaults to four and accepts a positive MAX_PARALLEL_CONNECTIONS override", () => {
    expect(getMaxParallelRequests({})).toBe(4);
    expect(getMaxParallelRequests({ MAX_PARALLEL_CONNECTIONS: "2" })).toBe(2);
    expect(getMaxParallelRequests({ MAX_PARALLEL_CONNECTIONS: "0" })).toBe(4);
    expect(getMaxParallelRequests({ MAX_PARALLEL_CONNECTIONS: "invalid" })).toBe(4);
  });

  test("does not run more operations in parallel than the configured limit", async () => {
    const limit = createRequestLimiter(2);
    let active = 0;
    let maximumActive = 0;
    const results = await Promise.allSettled(Array.from({ length: 6 }, async () => {
      const release = limit.acquire();
      if (!release) throw new Error("limit reached");
      active++;
      maximumActive = Math.max(maximumActive, active);
      try {
        await new Promise((resolve) => setTimeout(resolve, 5));
      } finally {
        active--;
        release();
      }
    }));
    expect(maximumActive).toBe(2);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(4);
  });
});

describe("JSON request logging", () => {
  test("records request and response details while redacting sensitive headers and query values", () => {
    const request = new Request("http://proxy.test/", {
      method: "POST",
      headers: {
        authorization: "Bearer request-secret",
        cookie: "session=request-secret",
        "x-request-id": "client-123",
      },
    });
    const record = createRequestLogRecord({
      datetime: new Date("2026-10-22T12:34:56.789Z"),
      requestId: "proxy-123",
      request,
      target: new URL("https://upstream.example/path?access_token=target-secret&mode=full"),
      remoteIp: "192.0.2.4",
      durationMs: 12.3456,
      responseStatus: 201,
      responseHeaders: new Headers({
        "content-type": "application/json",
        "set-cookie": "session=response-secret",
      }),
      outcome: "upstream",
    });

    expect(record.datetime).toBe("2026-10-22T12:34:56.789Z");
    expect(record.originIp).toBe("192.0.2.4");
    expect(record.targetUrl).toBe("https://upstream.example/path?access_token=%5BREDACTED%5D&mode=full");
    expect(record.durationMs).toBe(12.346);
    expect(record.method).toBe("POST");
    expect(record.responseStatus).toBe(201);
    expect(record.requestHeaders.authorization).toBe("[REDACTED]");
    expect(record.requestHeaders.cookie).toBe("[REDACTED]");
    expect(record.responseHeaders["set-cookie"]).toBe("[REDACTED]");
    expect(record.requestId).toBe("proxy-123");
    expect(record.outcome).toBe("upstream");
  });
});

describe("admin JSONL log endpoint", () => {
  const adminEnv = { ADMIN_USER: "operator", ADMIN_PASSWORD: "secret-pass" };
  const authHeader = `Basic ${Buffer.from("operator:secret-pass").toString("base64")}`;

  test("fails closed when admin credentials are not configured", async () => {
    const response = await handleAdminLogsRequest(new Request("http://proxy.test/admin/logs.jsonl"), createRequestLogStore(), {});
    expect(response.status).toBe(404);
  });

  test("requires HTTP Basic authentication and challenges unauthorized requests", async () => {
    const response = await handleAdminLogsRequest(new Request("http://proxy.test/admin/logs.jsonl"), createRequestLogStore(), adminEnv);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Basic");
    const invalid = await handleAdminLogsRequest(new Request("http://proxy.test/admin/logs.jsonl", {
      headers: { authorization: "Basic dXNlcjpiYWQ=" },
    }), createRequestLogStore(), adminEnv);
    expect(invalid.status).toBe(401);
  });

  test("returns only the newest 1000 JSONL entries with no-store headers", async () => {
    const store = createRequestLogStore();
    for (let index = 0; index < 1005; index++) store.append(JSON.stringify({ index }));
    const response = await handleAdminLogsRequest(new Request("http://proxy.test/admin/logs.jsonl", {
      headers: { authorization: authHeader },
    }), store, adminEnv);
    const records = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(records).toHaveLength(1000);
    expect(records[0].index).toBe(5);
    expect(records[999].index).toBe(1004);
  });

  test("allows only GET after successful authentication", async () => {
    const response = await handleAdminLogsRequest(new Request("http://proxy.test/admin/logs.jsonl", {
      method: "POST",
      headers: { authorization: authHeader },
    }), createRequestLogStore(), adminEnv);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });
});

describe("target security", () => {
  test("rejects localhost and private IPv4/IPv6 destinations", async () => {
    for (const url of [
      "http://localhost/", "http://service.local/", "http://127.0.0.1/",
      "http://10.0.0.1/", "http://172.16.0.1/", "http://192.168.1.1/",
      "http://[::1]/", "http://[fc00::1]/", "http://[fe80::1]/",
    ]) {
      await expect(verifyTarget(new URL(url))).rejects.toThrow();
    }
  });

  test("rejects non-HTTP schemes and embedded credentials", async () => {
    await expect(verifyTarget(new URL("file:///etc/passwd"))).rejects.toThrow();
    await expect(verifyTarget(new URL("https://user:pass@example.com/"))).rejects.toThrow();
  });
});
