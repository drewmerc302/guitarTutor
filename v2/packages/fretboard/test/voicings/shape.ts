import type { FretNumber, Voicing } from "@gt/contracts";

/**
 * Shape strings are written the way guitarists write them: from the
 * LOWEST-pitched string to the highest, so on a six-string the first
 * character is string 6 and the last is string 1 ("x32010" is open C). `x`
 * is a muted string. When any fret has two digits the frets are separated by
 * dashes ("8-10-10-9-8-8").
 *
 * The contract's `Voicing.frets` runs the other way: index 0 is string 1. So
 * `fromShape("x32010")` is `[0, 1, 0, 2, 3, null]`, and `toShape` reverses it
 * back.
 */
export function fromShape(shape: string): (FretNumber | null)[] {
  const tokens = shape.includes("-") ? shape.split("-") : Array.from(shape);
  const lowFirst = tokens.map((t) => {
    if (t === "x" || t === "X") return null;
    const n = Number(t);
    if (!Number.isInteger(n) || n < 0) throw new Error(`bad fret "${t}" in shape "${shape}"`);
    return n;
  });
  return lowFirst.reverse();
}

/** Inverse of {@link fromShape}: contract order (string 1 first) to a shape string (lowest string first). */
export function toShape(frets: readonly (FretNumber | null)[]): string {
  const lowFirst = [...frets].reverse().map((f) => (f === null ? "x" : String(f)));
  return lowFirst.some((t) => t.length > 1) ? lowFirst.join("-") : lowFirst.join("");
}

/** A minimal voicing carrying only the frets of a shape (for `describeVoicing`). */
export function voicingOf(shape: string): Voicing {
  const frets = fromShape(shape);
  return {
    frets,
    fingers: frets.map(() => null),
    barres: [],
    baseFret: 1,
    toneRoles: frets.map(() => null),
    omitted: [],
    source: "authored",
    difficulty: 0,
  };
}
