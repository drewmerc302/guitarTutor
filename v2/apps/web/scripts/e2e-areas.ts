/** Placeholder so the failing tests load; the mapping comes in the next commit. */
export const MATRIX = /^$/;
export const isMatrix = (_spec: string): boolean => false;
export function specsFor(_changed: readonly string[], _specs: readonly string[], _opts: { sizes: boolean }): { specs: string[]; all: boolean } {
  return { specs: [], all: false };
}
