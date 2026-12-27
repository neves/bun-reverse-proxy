import { sensitiveName } from "./sensitive-name";

export function redactTargetUrl(target: URL | null): string | null {
  if (!target) return null;
  const safeTarget = new URL(target);
  for (const key of new Set(safeTarget.searchParams.keys())) {
    if (sensitiveName.test(key)) safeTarget.searchParams.set(key, "[REDACTED]");
  }
  return safeTarget.toString();
}
