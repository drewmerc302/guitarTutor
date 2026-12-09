import type { ChordQualityId, Finger, FretNumber } from "@gt/contracts";

/**
 * Parse a six-string shape written the way guitarists write it, from string
 * 6 (lowest-pitched) to string 1, one character per string (`x` muted), and
 * return it in contract order (index 0 is string 1).
 */
function parse(shape: string): (number | null)[] {
  return Array.from(shape)
    .map((c) => (c === "x" ? null : Number(c)))
    .reverse();
}

/** An authored open shape in standard tuning. */
export interface AuthoredShape {
  /** Root pitch class. */
  root: number;
  quality: ChordQualityId;
  /** String 1 first. */
  frets: readonly (FretNumber | null)[];
  /** String 1 first. */
  fingers: readonly (Finger | null)[];
}

function shape(root: number, quality: ChordQualityId, frets: string, fingers: string): AuthoredShape {
  return Object.freeze({
    root,
    quality,
    frets: Object.freeze(parse(frets)),
    fingers: Object.freeze(parse(fingers) as (Finger | null)[]),
  });
}

const C = 0;
const D = 2;
const E = 4;
const F = 5;
const G = 7;
const A = 9;
const B = 11;

/**
 * Standard open chords and common extensions in standard tuning, with
 * fingerings. Written by us: frets and fingers from string 6 to string 1.
 * Order within a chord is preference order.
 */
export const AUTHORED: readonly AuthoredShape[] = Object.freeze([
  // Major
  shape(C, "maj", "x32010", "x32010"),
  shape(A, "maj", "x02220", "x01230"),
  shape(G, "maj", "320003", "210003"),
  shape(E, "maj", "022100", "023100"),
  shape(D, "maj", "xx0232", "xx0132"),
  // Minor
  shape(A, "m", "x02210", "x02310"),
  shape(E, "m", "022000", "023000"),
  shape(D, "m", "xx0231", "xx0231"),
  // Dominant seventh
  shape(C, "7", "x32310", "x32410"),
  shape(A, "7", "x02020", "x02030"),
  shape(G, "7", "320001", "320001"),
  shape(E, "7", "020100", "020100"),
  shape(D, "7", "xx0212", "xx0213"),
  shape(B, "7", "x21202", "x21304"),
  // Major seventh
  shape(C, "maj7", "x32000", "x32000"),
  shape(A, "maj7", "x02120", "x02130"),
  shape(G, "maj7", "320002", "320001"),
  shape(E, "maj7", "021100", "031200"),
  shape(D, "maj7", "xx0222", "xx0123"),
  shape(F, "maj7", "xx3210", "xx3210"),
  // Minor seventh
  shape(A, "m7", "x02010", "x02010"),
  shape(E, "m7", "020000", "020000"),
  shape(D, "m7", "xx0211", "xx0211"),
  // Suspended
  shape(D, "sus2", "xx0230", "xx0130"),
  shape(A, "sus2", "x02200", "x01200"),
  shape(C, "sus4", "x33011", "x34011"),
  shape(D, "sus4", "xx0233", "xx0134"),
  shape(A, "sus4", "x02230", "x01230"),
  shape(E, "sus4", "022200", "023400"),
  shape(A, "7sus4", "x02030", "x02030"),
  shape(E, "7sus4", "020200", "020300"),
  shape(D, "7sus4", "xx0213", "xx0213"),
  // Sixths
  shape(C, "6", "x32210", "x42310"),
  shape(A, "6", "x02222", "x01111"),
  shape(G, "6", "320000", "210000"),
  shape(E, "6", "022120", "023140"),
  shape(D, "6", "xx0202", "xx0102"),
  shape(A, "m6", "x02212", "x02314"),
  shape(E, "m6", "022020", "012030"),
  shape(D, "m6", "xx0201", "xx0201"),
  // Added ninths and ninths
  shape(C, "add9", "x32030", "x21030"),
  shape(E, "add9", "024100", "024100"),
  shape(E, "madd9", "024000", "013000"),
  shape(A, "madd9", "x02410", "x02410"),
  shape(E, "9", "020102", "020103"),
  // Augmented
  shape(C, "aug", "x32110", "x43120"),
  // Power chords
  shape(E, "5", "022xxx", "012xxx"),
  shape(A, "5", "x022xx", "x012xx"),
  shape(D, "5", "xx023x", "xx013x"),
]);

/** A movable CAGED form: an open shape in its home key, moved up by whole frets. */
export interface CagedForm {
  letter: "C" | "A" | "G" | "E" | "D";
  /** Pitch class of the open shape's root in standard tuning. */
  home: number;
  /** Open-position frets, string 1 first. */
  frets: readonly (number | null)[];
}

function form(letter: CagedForm["letter"], home: number, frets: string): CagedForm {
  return Object.freeze({ letter, home, frets: Object.freeze(parse(frets)) });
}

/**
 * The five CAGED forms for each quality that has them, as open-position
 * shapes in their home keys (string 6 to string 1). Moving a form up k frets
 * adds k to every fretted and open string; the open strings become the barre.
 * Where the open shape cannot move (it would need five fingers), the form
 * here is the movable variant of it.
 */
export const CAGED: Readonly<Partial<Record<ChordQualityId, readonly CagedForm[]>>> = Object.freeze({
  maj: Object.freeze([
    form("C", C, "x32010"),
    form("A", A, "x02220"),
    form("G", G, "320003"),
    form("E", E, "022100"),
    form("D", D, "xx0232"),
  ]),
  m: Object.freeze([
    form("C", C, "x3101x"),
    form("A", A, "x02210"),
    form("G", G, "31003x"),
    form("E", E, "022000"),
    form("D", D, "xx0231"),
  ]),
  "7": Object.freeze([
    form("C", C, "x3231x"),
    form("A", A, "x02020"),
    form("G", G, "320001"),
    form("E", E, "020100"),
    form("D", D, "xx0212"),
  ]),
  maj7: Object.freeze([
    form("C", C, "x32000"),
    form("A", A, "x02120"),
    form("G", G, "320002"),
    form("E", E, "021100"),
    form("D", D, "xx0222"),
  ]),
  m7: Object.freeze([
    form("C", C, "x3131x"),
    form("A", A, "x02010"),
    form("G", G, "3133xx"),
    form("E", E, "020000"),
    form("D", D, "xx0211"),
  ]),
});
