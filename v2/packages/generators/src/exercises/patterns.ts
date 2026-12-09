import type { ExercisePattern } from "@gt/contracts";

/** The part of a note a pattern needs. */
export interface PatternNote {
  string: number;
  midi: number;
}

function windows(count: number, size: number, step: (i: number) => number[]): number[][] {
  const out: number[][] = [];
  for (let i = 0; i + size <= count; i++) out.push(step(i));
  return out;
}

/**
 * The note groups of a pattern played upward over `notes` (an ordered note
 * list, low to high), as indices into `notes`. Concatenating the groups gives
 * the order the notes are played; each group is one musical unit, which is
 * what the `group-start` accent marks.
 *
 * - `straight`: every note once (groups of one).
 * - `double-pick`: every note twice, `[i, i]`.
 * - `groups-of-k` (3 to 6): `k` consecutive notes from each start, sliding
 *   by one: `[0,1,2], [1,2,3], ...` (EX-1). No groups when fewer than `k` notes.
 * - `thirds` / `fourths`: pairs `[i, i + 2]` / `[i, i + 3]`, low note first.
 * - `diatonic-triads`: `[i, i + 2, i + 4]`.
 * - `string-skip`: `[i, j]` where `j` is the first later note whose string is
 *   two strings away from note `i`'s; notes with no such partner start no group.
 * - `one-per-string`: the first note met on each string (groups of one), the
 *   sweep shape of an arpeggio.
 * - `spider`: `notes` is the chromatic spider list (four consecutive frets per
 *   string, see `exercise`), played in fours: one group of four per string.
 *
 * Pure; returns a new array. Playing downward is the same pattern over the
 * reversed list, so a caller reverses `notes` and maps indices back.
 * @public
 */
export function patternGroups(pattern: ExercisePattern, notes: readonly PatternNote[]): number[][] {
  const n = notes.length;
  switch (pattern) {
    case "straight":
      return notes.map((_, i) => [i]);
    case "double-pick":
      return notes.map((_, i) => [i, i]);
    case "groups-of-3":
      return windows(n, 3, (i) => [i, i + 1, i + 2]);
    case "groups-of-4":
      return windows(n, 4, (i) => [i, i + 1, i + 2, i + 3]);
    case "groups-of-5":
      return windows(n, 5, (i) => [i, i + 1, i + 2, i + 3, i + 4]);
    case "groups-of-6":
      return windows(n, 6, (i) => [i, i + 1, i + 2, i + 3, i + 4, i + 5]);
    case "thirds":
      return windows(n, 3, (i) => [i, i + 2]);
    case "fourths":
      return windows(n, 4, (i) => [i, i + 3]);
    case "diatonic-triads":
      return windows(n, 5, (i) => [i, i + 2, i + 4]);
    case "string-skip": {
      const out: number[][] = [];
      notes.forEach((note, i) => {
        for (let j = i + 1; j < n; j++) {
          if (Math.abs((notes[j] as PatternNote).string - note.string) === 2) {
            out.push([i, j]);
            break;
          }
        }
      });
      return out;
    }
    case "one-per-string": {
      const seen = new Set<number>();
      const out: number[][] = [];
      notes.forEach((note, i) => {
        if (seen.has(note.string)) return;
        seen.add(note.string);
        out.push([i]);
      });
      return out;
    }
    case "spider": {
      const out: number[][] = [];
      for (let i = 0; i < n; i += 4) {
        const group: number[] = [];
        for (let k = i; k < Math.min(i + 4, n); k++) group.push(k);
        out.push(group);
      }
      return out;
    }
  }
}
