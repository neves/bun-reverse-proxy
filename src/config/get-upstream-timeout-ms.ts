import { positiveInteger } from "./positive-integer";

export const UPSTREAM_TIMEOUT_MS = 15_000;

export function getUpstreamTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  return positiveInteger(env.PROXY_TIMEOUT_MS, UPSTREAM_TIMEOUT_MS);
}
