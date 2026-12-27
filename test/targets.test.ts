import { describe, expect, mock, test } from "bun:test";
import { targetFromRequest, verifyTarget } from "../proxy";

describe("target extraction", () => {
  test("uses HTTPS by default and retains path and query", () => {
    const target = targetFromRequest(new Request("http://proxy.test/example.com/a/b?x=1&y=two"));
    expect(target.href).toBe("https://example.com/a/b?x=1&y=two");
  });

  test("accepts explicit HTTP and HTTPS targets", () => {
    expect(targetFromRequest(new Request("http://proxy.test/http://example.com/x")).href).toBe(
      "http://example.com/x",
    );
    expect(targetFromRequest(new Request("http://proxy.test/https://example.com/x")).href).toBe(
      "https://example.com/x",
    );
  });

  test("rejects an empty target, malformed URL, unsupported protocol and URL credentials", () => {
    expect(() => targetFromRequest(new Request("http://proxy.test/"))).toThrow();
    expect(() => targetFromRequest(new Request("http://proxy.test/https://%zz"))).toThrow();
    expect(() => targetFromRequest(new Request("http://proxy.test/ftp://example.com/a"))).toThrow();
    expect(() =>
      targetFromRequest(new Request("http://proxy.test/https://user:pass@example.com/")),
    ).toThrow();
  });
});

describe("target security", () => {
  test("rejects localhost and private IPv4/IPv6 destinations", async () => {
    for (const url of [
      "http://localhost/",
      "http://service.local/",
      "http://127.0.0.1/",
      "http://10.0.0.1/",
      "http://172.16.0.1/",
      "http://192.168.1.1/",
      "http://[::1]/",
      "http://[fc00::1]/",
      "http://[fe80::1]/",
    ]) {
      await expect(verifyTarget(new URL(url))).rejects.toThrow();
    }
  });

  test("rejects non-HTTP schemes and embedded credentials", async () => {
    await expect(verifyTarget(new URL("file:///etc/passwd"))).rejects.toThrow();
    await expect(verifyTarget(new URL("https://user:pass@example.com/"))).rejects.toThrow();
  });
});

describe("address validation", () => {
  test.each([
    "localhost.",
    "api.localhost",
    "device.local.",
    "0.0.0.0",
    "100.64.0.1",
    "100.127.255.255",
    "169.254.1.2",
    "172.31.255.255",
    "198.19.1.2",
    "224.0.0.1",
    "255.255.255.255",
    "[::]",
    "[fd00::1]",
    "[febf::1]",
    "[ff02::1]",
    "[::ffff:127.0.0.1]",
    "[::ffff:a00:1]",
    "[::ffff:c0a8:1]",
    "[::ffff:a9fe:1]",
  ])("rejects %s before resolving names", async (host) => {
    const resolve = mock(() => Promise.resolve([]));
    await expect(verifyTarget(new URL(`https://${host}/`), resolve)).rejects.toThrow(
      /Local|Private/,
    );
    expect(resolve).not.toHaveBeenCalled();
  });

  test.each(["1.1.1.1", "100.128.0.1", "172.32.0.1", "[2606:4700:4700::1111]", "[::ffff:8.8.8.8]"])(
    "allows public literals without DNS for %s",
    async (host) => {
      const resolve = mock(() => Promise.resolve([]));
      await verifyTarget(new URL(`https://${host}/`), resolve);
      expect(resolve).not.toHaveBeenCalled();
    },
  );

  test("requires every DNS answer to be a valid public address", async () => {
    const url = new URL("https://upstream.example:8080/");
    const ipv4 = { address: "1.1.1.1", family: 4 };
    const ipv6 = { address: "2606:4700:4700::1111", family: 6 };
    const resolve = mock(() => Promise.resolve([ipv4, ipv6]));
    await verifyTarget(url, resolve);
    expect(resolve).toHaveBeenCalledWith("upstream.example", { all: true, verbatim: true });

    for (const answers of [
      [],
      [ipv4, { address: "10.0.0.1", family: 4 }],
      [ipv4, { address: "::ffff:192.168.1.1", family: 6 }],
      [ipv6, { address: "fe80::1%lo", family: 6 }],
      [{ address: "bogus", family: 4 }],
    ]) {
      await expect(verifyTarget(url, () => Promise.resolve(answers))).rejects.toThrow(
        "non-routable",
      );
    }
  });
});
