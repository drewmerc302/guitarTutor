import type { ChordSymbol, Key, NoteName, Tick } from "@gt/contracts";
import { CHORDS, SCALES } from "@gt/theory";

/** Freezes a value and everything reachable from it. */
export function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** Turns -0 into 0 so equal geometry compares equal. */
export function nz(n: number): number {
  return n === 0 ? 0 : n;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

/** A spelled note as text: letter plus `#`, `##`, `b` or `bb`. */
export function noteText(n: NoteName): string {
  const mark = n.accidental > 0 ? "#".repeat(n.accidental) : "b".repeat(-n.accidental);
  return `${n.letter}${mark}`;
}

/** A chord as text: root, quality symbol and slash bass, for example `Am7` or `E/G#`. */
export function chordText(c: ChordSymbol): string {
  const bass = c.bass === undefined ? "" : `/${noteText(c.bass)}`;
  return `${noteText(c.root)}${CHORDS[c.quality].symbol}${bass}`;
}

/** Key label: "B minor", "C major", or the mode name for modal keys ("D dorian"). */
export function keyText(key: Key): string {
  const mode =
    key.mode === "ionian" ? "major" : key.mode === "aeolian" ? "minor" : SCALES[key.mode].name.toLowerCase();
  return `${noteText(key.tonic)} ${mode}`;
}

/** Index of the bar holding `tick` in sorted bars (0 before the first bar, the last bar past the end). */
export function barIndexAt(bars: readonly { startTick: Tick }[], tick: Tick): number {
  let lo = 0;
  let hi = bars.length - 1;
  let found = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((bars[mid] as { startTick: Tick }).startTick <= tick) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}
