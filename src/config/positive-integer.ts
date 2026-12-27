export function positiveInteger(
  value: string | undefined,
  fallback: number,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const number = Number(value);
  return number > 0 && number <= maximum ? number : fallback;
}
