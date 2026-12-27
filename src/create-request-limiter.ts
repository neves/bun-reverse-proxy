export function createRequestLimiter(maxParallel: number): { acquire: () => (() => void) | null } {
  let active = 0;
  return {
    acquire() {
      if (active >= maxParallel) return null;
      active++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        active--;
      };
    },
  };
}
