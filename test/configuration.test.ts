import { describe, expect, test } from "bun:test";
import { getListenPort, getMaxParallelRequests, getUpstreamTimeoutMs } from "../proxy";

describe("configuration", () => {
  test("accepts positive decimal values and the full port range", () => {
    expect(getListenPort({ PORT: "1" })).toBe(1);
    expect(getListenPort({ PORT: "08080" })).toBe(8080);
    expect(getListenPort({ PORT: "65535" })).toBe(65535);
    expect(getListenPort({ PORT: "65536" })).toBe(1064);
    expect(getMaxParallelRequests({ MAX_PARALLEL_CONNECTIONS: "2" })).toBe(2);
    expect(getUpstreamTimeoutMs({ PROXY_TIMEOUT_MS: "2500" })).toBe(2500);
  });

  test.each([undefined, "", "0", "-1", "1.5", " 42", "1e3", "abc", "9007199254740992"])(
    "falls back to defaults for %p",
    (value) => {
      expect(getListenPort({ PORT: value })).toBe(1064);
      expect(getMaxParallelRequests({ MAX_PARALLEL_CONNECTIONS: value })).toBe(4);
      expect(getUpstreamTimeoutMs({ PROXY_TIMEOUT_MS: value })).toBe(15_000);
    },
  );
});
