import { describe, expect, mock, test } from "bun:test";
import {
  forwardedRequestInit,
  forwardedResponseHeaders,
  hopByHop,
  proxyResponse,
  UPSTREAM_TIMEOUT_MS,
} from "../proxy";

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
    expect(
      forwardedRequestInit(new Request("http://proxy.test/x", { method: "HEAD" })).body,
    ).toBeUndefined();
  });

  test("sets a 15-second upstream timeout", () => {
    const init = forwardedRequestInit(new Request("http://proxy.test/x"));
    expect(UPSTREAM_TIMEOUT_MS).toBe(15_000);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.signal?.aborted).toBe(false);
  });

  test("preserves response status, body and end-to-end headers but removes framing headers", async () => {
    const result = proxyResponse(
      new Response("answer", {
        status: 201,
        headers: {
          "content-type": "text/plain",
          "x-upstream": "ok",
          connection: "keep-alive",
          "transfer-encoding": "chunked",
        },
      }),
    );
    expect(result.status).toBe(201);
    expect(await result.text()).toBe("answer");
    expect(result.headers.get("x-upstream")).toBe("ok");
    expect(result.headers.has("connection")).toBe(false);
    expect(result.headers.has("transfer-encoding")).toBe(false);
    expect(result.headers.has("content-length")).toBe(false);
  });
});

test("drops hop-by-hop and Connection-nominated fields in both directions", () => {
  const source = new Headers({
    connection: " , Close, X-Private, , bad name, ",
    "x-private": "local",
    "x-public": "shared",
    "content-length": "42",
  });
  for (const name of hopByHop) {
    if (name !== "connection") source.set(name, "local");
  }
  const init = forwardedRequestInit(new Request("http://proxy.test/x", { headers: source }));
  const responseHeaders = forwardedResponseHeaders(source);
  for (const headers of [new Headers(init.headers), responseHeaders]) {
    for (const name of hopByHop) expect(headers.has(name)).toBe(false);
    expect(headers.has("x-private")).toBe(false);
    expect(headers.get("x-public")).toBe("shared");
  }
  expect(init.redirect).toBe("manual");
  expect(responseHeaders.has("content-length")).toBe(false);
  expect(source.get("x-private")).toBe("local");
});

describe("stream completion", () => {
  test("completes empty responses immediately", () => {
    const complete = mock();
    const result = proxyResponse(new Response(null, { status: 204 }), complete);
    expect(result.status).toBe(204);
    expect(result.body).toBeNull();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(proxyResponse(new Response(null)).body).toBeNull();
  });

  test("streams bytes unchanged and calls the callback once at EOF", async () => {
    const complete = mock();
    const source = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(Uint8Array.of(0, 255));
        controller.enqueue(Uint8Array.of(1, 2));
        controller.close();
      },
    });
    const result = proxyResponse(new Response(source, { statusText: "Done" }), complete);
    expect(result.statusText).toBe("Done");
    expect(complete).not.toHaveBeenCalled();
    expect(await result.bytes()).toEqual(Uint8Array.of(0, 255, 1, 2));
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test("propagates read errors and still completes once", async () => {
    const complete = mock();
    const source = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new Error("stream failed"));
      },
    });
    const result = proxyResponse(new Response(source), complete);
    await expect(result.text()).rejects.toThrow("stream failed");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test("cancels a pending read upstream and completes once", async () => {
    const complete = mock();
    const cancel = mock();
    const source = new ReadableStream<Uint8Array>({ cancel });
    const result = proxyResponse(new Response(source), complete);
    const reader = result.body?.getReader();
    const pending = reader?.read();
    await reader?.cancel("client left");
    expect((await pending)?.done).toBe(true);
    expect(cancel).toHaveBeenCalledWith("client left");
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test("completes once when a read fails during cancellation", async () => {
    const complete = mock();
    const started = Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();
    const source = new ReadableStream<Uint8Array>({
      pull: started.resolve,
    });
    const reader = proxyResponse(new Response(source), complete).body?.getReader();
    const pending = reader?.read();
    const controller = await started.promise;
    controller.error(new Error("connection lost"));
    await Promise.allSettled([pending, reader?.cancel()]);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  test("completes even if upstream cancellation fails", async () => {
    const complete = mock();
    const source = new ReadableStream<Uint8Array>({
      cancel() {
        throw new Error("cancel failed");
      },
    });
    const result = proxyResponse(new Response(source), complete);
    await expect(result.body?.cancel()).rejects.toThrow("cancel failed");
    expect(complete).toHaveBeenCalledTimes(1);
  });
});
