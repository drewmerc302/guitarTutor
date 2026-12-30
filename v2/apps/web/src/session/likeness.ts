/** How alike two names are, for a search with a slip in it and for names that were typed twice. */

/** The two-letter pieces of a text, with how often each comes: what two names share is how alike they are. */
function pairs(text: string): Map<string, number> {
  const letters = [...text.toLowerCase().replace(/\s+/g, " ").trim()];
  const found = new Map<string, number>();
  for (let i = 0; i + 1 < letters.length; i++) {
    const pair = `${letters[i] ?? ""}${letters[i + 1] ?? ""}`;
    found.set(pair, (found.get(pair) ?? 0) + 1);
  }
  return found;
}

/** 0 to 1: how much of two names is the same (the Dice coefficient of their letter pairs). */
export function likeness(a: string, b: string): number {
  const [left, right] = [pairs(a), pairs(b)];
  let shared = 0;
  for (const [pair, n] of left) shared += Math.min(n, right.get(pair) ?? 0);
  const total = [...left.values(), ...right.values()].reduce((sum, n) => sum + n, 0);
  return total === 0 ? 0 : (2 * shared) / total;
}
