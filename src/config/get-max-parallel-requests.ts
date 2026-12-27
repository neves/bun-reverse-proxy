import { positiveInteger } from "./positive-integer";

export const DEFAULT_MAX_PARALLEL_CONNECTIONS = 4;

export function getMaxParallelRequests(env: NodeJS.ProcessEnv = process.env): number {
  return positiveInteger(env.MAX_PARALLEL_CONNECTIONS, DEFAULT_MAX_PARALLEL_CONNECTIONS);
}
