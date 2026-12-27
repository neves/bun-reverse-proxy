import { timingSafeEqual } from "node:crypto";

export function basicCredentialsMatch(
  header: string | null,
  username: string,
  password: string,
): boolean {
  const token = header?.match(/^Basic\s+([A-Za-z0-9+/]+={0,2})$/i)?.[1];
  if (!token || username.includes(":")) return false;

  let supplied: Uint8Array;
  try {
    supplied = Uint8Array.fromBase64(token);
  } catch {
    return false;
  }

  // Compare the entire UTF-8 user:password pair, including any colons in the password.
  const expected = Buffer.from(`${username}:${password}`);
  const padded = Buffer.alloc(expected.length);
  padded.set(supplied.subarray(0, expected.length));
  return timingSafeEqual(padded, expected) && supplied.length === expected.length;
}
