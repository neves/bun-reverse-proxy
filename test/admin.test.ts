import { describe, expect, test } from "bun:test";
import { createRequestLogStore, handleAdminLogsRequest } from "../proxy";

const env = { ADMIN_USER: "operator", ADMIN_PASSWORD: "secret-pass" };
const auth = `Basic ${Buffer.from("operator:secret-pass").toString("base64")}`;

function adminRequest(authorization?: string, method = "GET") {
  return new Request("http://proxy.test/admin/logs.jsonl", {
    method,
    headers: authorization ? { authorization } : {},
  });
}

describe("admin JSONL log endpoint", () => {
  test("fails closed if either credential is missing", async () => {
    for (const config of [{}, { ADMIN_USER: "operator" }, { ADMIN_PASSWORD: "secret-pass" }]) {
      const response = await handleAdminLogsRequest(
        adminRequest(auth),
        createRequestLogStore(),
        config,
      );
      expect(response.status).toBe(404);
      expect(response.headers.has("www-authenticate")).toBe(false);
    }
  });

  test.each([
    undefined,
    "Bearer token",
    "Basic !!!",
    "Basic A",
    "Basic dXNlcg==",
    `Basic ${btoa("operator:wrong")}`,
    `Basic ${btoa("wrong:secret-pass")}`,
    `Basic ${btoa("operator:secret-pass-extra")}`,
  ])("challenges absent, malformed or incorrect credentials (%#)", async (header) => {
    const response = await handleAdminLogsRequest(
      adminRequest(header),
      createRequestLogStore(),
      env,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Basic");
  });

  test("accepts UTF-8 and colons in passwords", async () => {
    const header = `basic ${Buffer.from("usuário:p:a:ss").toString("base64")}`;
    const response = await handleAdminLogsRequest(adminRequest(header), createRequestLogStore(), {
      ADMIN_USER: "usuário",
      ADMIN_PASSWORD: "p:a:ss",
    });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });

  test("returns only the newest 1000 JSONL entries with no-store headers", async () => {
    const store = createRequestLogStore();
    for (let index = 0; index < 1005; index++) store.append(JSON.stringify({ index }));
    const response = await handleAdminLogsRequest(adminRequest(auth), store, env);
    const lines = (await response.text()).trim().split("\n");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/x-ndjson");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(lines).toHaveLength(1000);
    expect(lines[0]).toBe('{"index":5}');
    expect(lines[999]).toBe('{"index":1004}');
  });

  test("allows only GET after successful authentication", async () => {
    const store = createRequestLogStore();
    const denied = await handleAdminLogsRequest(adminRequest(undefined, "POST"), store, env);
    expect(denied.status).toBe(401);
    const response = await handleAdminLogsRequest(adminRequest(auth, "POST"), store, env);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET");
  });
});
