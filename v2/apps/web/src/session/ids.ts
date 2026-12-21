/**
 * Ids that sort by when they were made: a time that always goes up, then a random number, so that
 * two pages do not make the same one. The Library orders its items by them.
 */
export function createIds(epochMs: () => number, random: () => number): () => string {
  let last = -Infinity;
  return () => {
    last = Math.max(epochMs(), last + 1);
    return `${String(last)}-${String(random())}`;
  };
}
