import type { LookupAddress, LookupAllOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isBlockedAddress } from "./is-blocked-address";

export type Lookup = (hostname: string, options: LookupAllOptions) => Promise<LookupAddress[]>;

/** Validate literals directly and reject a hostname if any of its DNS answers is blocked. */
export async function verifyTarget(target: URL, resolve: Lookup = lookup): Promise<void> {
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw new Error("Only HTTP(S) targets are allowed");
  }
  if (target.username || target.password) throw new Error("Target URL credentials are not allowed");

  const hostname = target.hostname.replace(/^\[|\]$/g, "");
  if (/(^|\.)(localhost|local)\.?$/i.test(hostname)) {
    throw new Error("Local targets are not allowed");
  }
  if (isIP(hostname)) {
    if (isBlockedAddress(hostname)) throw new Error("Private IP targets are not allowed");
    return;
  }

  const addresses = await resolve(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isBlockedAddress(address))) {
    throw new Error("Target resolves to a private or non-routable IP");
  }
}
