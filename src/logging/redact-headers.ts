import { sensitiveName } from "./sensitive-name";

export function redactHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [name, value] of headers) {
    result[name] = sensitiveName.test(name) ? "[REDACTED]" : value;
  }
  return result;
}
