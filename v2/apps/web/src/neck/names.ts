import type { NeckVM, OverlayMembership } from "@gt/contracts";

/** Which lens or lenses a note belongs to, when two are laid over each other. */
export function overlayWords(membership: OverlayMembership, names: { a: string; b: string }): string {
  return membership === "a" ? `in ${names.a}` : membership === "b" ? `in ${names.b}` : `in ${names.a} and ${names.b}`;
}

/** What the drawing shows, for its accessible name: the pattern and the frets in view. It says nothing that changes from note to note. */
export function neckName(title: string, neck: NeckVM): string {
  const frets = neck.fretNumbers.map((n) => n.fret);
  const span = `frets ${Math.min(...frets)} to ${Math.max(...frets)}`;
  const shown = neck.nut === null ? span : `open strings and ${span}`;
  return title === "" ? shown.charAt(0).toUpperCase() + shown.slice(1) : `${title}, ${shown}`;
}

/** Bends of up to a step have names of their own. */
const BEND_NAMES: Readonly<Record<string, string>> = {
  "1/4": "quarter-step bend",
  "1/2": "half-step bend",
  "3/4": "three-quarter-step bend",
  full: "full bend",
};
const FRACTIONS: Readonly<Record<string, string>> = { "1/4": "a quarter", "1/2": "a half", "3/4": "three quarters" };

/** A bend's amount in words, from the text it is set in ("full", "1/2", "1 1/2"). */
export function bendName(label: string): string {
  const [whole, fraction] = label.split(" ");
  return BEND_NAMES[label] ?? `bend of ${whole}${fraction === undefined ? "" : ` and ${FRACTIONS[fraction] ?? fraction}`} steps`;
}
