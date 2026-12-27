import { expect, test } from "bun:test";
import { createRequestLimiter } from "../proxy";

test("rejects excess requests and releases each slot only once", () => {
  const limit = createRequestLimiter(2);
  const first = limit.acquire();
  const second = limit.acquire();
  expect(first).toBeFunction();
  expect(second).toBeFunction();
  expect(limit.acquire()).toBeNull();

  first?.();
  const replacement = limit.acquire();
  expect(replacement).toBeFunction();
  first?.();
  expect(limit.acquire()).toBeNull();

  second?.();
  replacement?.();
  expect(limit.acquire()).toBeFunction();
  expect(limit.acquire()).toBeFunction();
  expect(limit.acquire()).toBeNull();
});
