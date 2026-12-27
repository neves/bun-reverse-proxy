import { positiveInteger } from "./positive-integer";

export function getListenPort(env: NodeJS.ProcessEnv = process.env): number {
  return positiveInteger(env.PORT, 1064, 65_535);
}
