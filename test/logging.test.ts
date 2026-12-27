import { describe, expect, test } from "bun:test";
import { createRequestLogRecord, createRequestLogStore } from "../proxy";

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
    expect(record.targetUrl).toBe(
      "https://upstream.example/path?access_token=%5BREDACTED%5D&mode=full",
    );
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

test("redacts repeated sensitive parameters without changing the upstream URL", () => {
  const target = new URL("https://upstream.example/?token=a&token=b&api_key=c&mode=read");
  const record = createRequestLogRecord({
    datetime: new Date(),
    requestId: "id",
    request: new Request("http://proxy.test/"),
    target,
    remoteIp: null,
    durationMs: 1,
    responseStatus: 502,
    responseHeaders: new Headers(),
    outcome: "upstream_error",
    errorType: "TimeoutError",
  });
  expect(target.search).toBe("?token=a&token=b&api_key=c&mode=read");
  expect(record.targetUrl).toBe(
    "https://upstream.example/?token=%5BREDACTED%5D&api_key=%5BREDACTED%5D&mode=read",
  );
  expect(record.errorType).toBe("TimeoutError");
});

test("log stores start empty, bound the output and end each line with a newline", () => {
  const store = createRequestLogStore(2);
  expect(store.read()).toBe("");
  store.append("first");
  store.append("second");
  store.append("third");
  expect(store.read()).toBe("second\nthird\n");
  const fallback = createRequestLogStore(0);
  fallback.append("line");
  expect(fallback.read()).toBe("line\n");
});
