import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams, oracleChordPcs } from "@gt/testkit";
import type { ChordQualityId, ChordSymbol, Key, NoteName, PitchClass } from "@gt/contracts";
import { parseNote, pc } from "../../src/notes/index.js";
import {
  CHORDS,
  chordPcs,
  chordToneRole,
  harmonise,
  nameChord,
  parseChord,
  romanNumeral,
} from "../../src/chords/index.js";

const n = (text: string): NoteName => {
  const r = parseNote(text);
  if (!r.ok) throw new Error(`bad note ${text}`);
  return r.value;
};

const noteText = (x: NoteName): string =>
  x.letter + (x.accidental < 0 ? "b".repeat(-x.accidental) : "#".repeat(x.accidental));

/** Test-side formatter: root, the quality's display suffix, optional slash bass. */
const chordText = (s: ChordSymbol): string =>
  noteText(s.root) + CHORDS[s.quality].symbol + (s.bass === undefined ? "" : `/${noteText(s.bass)}`);

const sym = (root: string, quality: ChordQualityId, bass?: string): ChordSymbol =>
  bass === undefined ? { root: n(root), quality } : { root: n(root), quality, bass: n(bass) };

const key = (tonic: string, mode: Key["mode"]): Key => ({ tonic: n(tonic), mode });

/** Plain root spellings for the 12 pitch classes (sharps; Tonal reads either). */
const ROOTS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const QUALITY_IDS: ChordQualityId[] = [
  "maj", "m", "dim", "aug", "sus2", "sus4", "5", "6", "m6", "6/9",
  "7", "maj7", "m7", "m7b5", "dim7", "mMaj7", "9", "maj9", "m9", "11",
  "m11", "13", "add9", "madd9", "7sus4", "7b9", "7#9", "7#11", "7b13", "7alt",
];

/**
 * Our quality id mapped to Tonal's chord suffix. Tonal has a chord for every
 * one of our 30 ids, so none falls back to an interval-formula comparison.
 * Notes: Tonal writes major as the bare root and 6/9 as "69"; Tonal's "11"
 * omits the third and its "7b13" omits the fifth, and our table follows the
 * same voicing conventions; "7alt" is the 7#5#9 set in both.
 */
const TONAL_SUFFIX: Record<ChordQualityId, string> = {
  maj: "",
  m: "m",
  dim: "dim",
  aug: "aug",
  sus2: "sus2",
  sus4: "sus4",
  "5": "5",
  "6": "6",
  m6: "m6",
  "6/9": "69",
  "7": "7",
  maj7: "maj7",
  m7: "m7",
  m7b5: "m7b5",
  dim7: "dim7",
  mMaj7: "mMaj7",
  "9": "9",
  maj9: "maj9",
  m9: "m9",
  "11": "11",
  m11: "m11",
  "13": "13",
  add9: "add9",
  madd9: "madd9",
  "7sus4": "7sus4",
  "7b9": "7b9",
  "7#9": "7#9",
  "7#11": "7#11",
  "7b13": "7b13",
  "7alt": "7alt",
};

/** Every parse token of 03 section 1.3 and the quality it must give. */
const TOKENS: [string, ChordQualityId][] = [
  ["", "maj"],
  ["maj", "maj"],
  ["M", "maj"],
  ["m", "m"],
  ["min", "m"],
  ["-", "m"],
  ["dim", "dim"],
  ["o", "dim"],
  ["aug", "aug"],
  ["+", "aug"],
  ["sus2", "sus2"],
  ["sus4", "sus4"],
  ["5", "5"],
  ["6", "6"],
  ["m6", "m6"],
  ["6/9", "6/9"],
  ["7", "7"],
  ["maj7", "maj7"],
  ["m7", "m7"],
  ["m7b5", "m7b5"],
  ["ø", "m7b5"],
  ["dim7", "dim7"],
  ["mMaj7", "mMaj7"],
  ["9", "9"],
  ["maj9", "maj9"],
  ["m9", "m9"],
  ["11", "11"],
  ["m11", "m11"],
  ["13", "13"],
  ["add9", "add9"],
  ["madd9", "madd9"],
  ["7sus4", "7sus4"],
  ["7b9", "7b9"],
  ["7#9", "7#9"],
  ["7#11", "7#11"],
  ["7b13", "7b13"],
  ["7alt", "7alt"],
];

const sortedPcs = (pcs: readonly number[]): number[] => [...new Set(pcs)].sort((a, b) => a - b);

describe("chords", () => {
  test("TH-CH-1 parseChord('F#m7b5/C') gives root F#, quality m7b5, bass C", () => {
    const r = parseChord("F#m7b5/C");
    expect(r).toEqual({
      ok: true,
      value: { root: { letter: "F", accidental: 1 }, quality: "m7b5", bass: { letter: "C", accidental: 0 } },
    });
  });

  test("TH-CH-2 parseChord('Cmaj7') keeps maj7 (never folded down to C)", () => {
    const r = parseChord("Cmaj7");
    expect(r).toEqual({ ok: true, value: { root: { letter: "C", accidental: 0 }, quality: "maj7" } });
    for (const text of ["C9", "C13", "Cm11", "C7b9", "C7alt", "Cadd9"]) {
      const p = parseChord(text);
      expect(p.ok && p.value.quality).toBe(text.slice(1));
    }
  });

  test("TH-CH-3 harmonise('A', 'aeolian', 'triad') gives Am Bdim C Dm Em F G", () => {
    const h = harmonise(n("A"), "aeolian", "triad");
    expect(h.map((x) => (x.chord === null ? null : chordText(x.chord)))).toEqual([
      "Am", "Bdim", "C", "Dm", "Em", "F", "G",
    ]);
    expect(h.map((x) => x.degree)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(h.map((x) => x.numeral.text)).toEqual(["i", "ii°", "bIII", "iv", "v", "bVI", "bVII"]);
    expect(h[0]?.intervals).toEqual([0, 3, 7]);
  });

  test("TH-CH-4 harmonise('C', 'ionian', 'seventh') gives Cmaj7 Dm7 Em7 Fmaj7 G7 Am7 Bm7b5", () => {
    const h = harmonise(n("C"), "ionian", "seventh");
    expect(h.map((x) => (x.chord === null ? null : chordText(x.chord)))).toEqual([
      "Cmaj7", "Dm7", "Em7", "Fmaj7", "G7", "Am7", "Bm7b5",
    ]);
    expect(h.map((x) => x.numeral.text)).toEqual(["Imaj7", "ii7", "iii7", "IVmaj7", "V7", "vi7", "viiø7"]);
  });

  test("TH-CH-4 harmonise above seventh keeps the full stack in intervals", () => {
    expect(harmonise(n("C"), "ionian", "ninth")[2]?.intervals).toEqual([0, 3, 7, 10, 13]);
    expect(harmonise(n("C"), "ionian", "eleventh")[0]?.intervals).toEqual([0, 4, 7, 11, 14, 17]);
    expect(harmonise(n("C"), "ionian", "thirteenth")[4]?.intervals).toEqual([0, 4, 7, 10, 14, 17, 21]);
  });

  // J14: ninth and above name a stack by the largest quality that is a subset
  // of the stack and holds its root, third and seventh (ties by NAMING_PRIORITY).
  const names = (level: "ninth" | "eleventh" | "thirteenth"): (string | null)[] =>
    harmonise(n("C"), "ionian", level).map((x) => (x.chord === null ? null : chordText(x.chord)));

  test("J14 C ionian ninth names", () => {
    expect(names("ninth")).toEqual([
      "Cmaj9", // C E G B D: exactly maj9
      "Dm9", // D F A C E: exactly m9
      "Em7", // E G B D F: the F is a b9, no quality has a minor third with a b9, so the largest fit is m7
      "Fmaj9", // F A C E G: exactly maj9
      "G9", // G B D F A: exactly 9
      "Am9", // A C E G B: exactly m9
      "Bm7b5", // B D F A C: the C is a b9 that fits nothing, so the largest fit is m7b5 (as at the seventh level)
    ]);
  });

  test("J14 C ionian eleventh names", () => {
    expect(names("eleventh")).toEqual([
      "Cmaj9", // C E G B D F: the table's 11 has no third and needs a b7; the largest fit is maj9
      "Dm11", // D F A C E G: exactly m11
      "Em7", // E G B D F A: the F (b9) blocks m9 and m11, so m7
      "Fmaj9", // F A C E G B: the #11 (B) fits only 7#11, which needs a dominant seventh; the largest fit is maj9
      "G9", // G B D F A C: 11 has no third so it is out; 13 needs the E; the largest fit with a third is 9
      "Am11", // A C E G B D: exactly m11
      "Bm7b5", // B D F A C E: nothing larger than m7b5 fits
    ]);
  });

  test("J14 C ionian thirteenth names, consistent with the seventh level", () => {
    expect(names("thirteenth")).toEqual([
      "Cmaj9", // no maj13 in the table: the largest fit is maj9
      "Dm11", // D F A C E G B: m11 (6 tones) fits; the B adds nothing nameable
      "Em7", // E G B D F A C: m7 (the b9 blocks m9)
      "Fmaj9", // F A C E G B D: maj9 (the #11 is not nameable with a major seventh)
      "G13", // G B D F A C E: exactly 13
      "Am11", // A C E G B D F: m11
      "Bm7b5", // B D F A C E G: m7b5
    ]);
    const seventh = harmonise(n("C"), "ionian", "seventh");
    const thirteenth = harmonise(n("C"), "ionian", "thirteenth");
    for (let i = 0; i < 7; i++) {
      const s = seventh[i]?.chord;
      const x = thirteenth[i]?.chord;
      expect(x).not.toBeNull();
      expect(x?.root).toEqual(s?.root);
      const sd = CHORDS[s?.quality ?? "maj"].intervals;
      const xd = CHORDS[x?.quality ?? "maj"].intervals;
      expect(xd.includes(3)).toBe(sd.includes(3));
      expect(xd.includes(4)).toBe(sd.includes(4));
      expect(xd.some((v) => v === 10 || v === 11)).toBe(sd.some((v) => v === 10 || v === 11));
    }
  });

  test("J14 other modes give seven entries with the full stack in intervals", () => {
    for (const mode of ["dorian", "mixolydian", "lydian", "phrygian", "locrian", "harmonic-minor"] as const) {
      for (const level of ["ninth", "eleventh", "thirteenth"] as const) {
        const h = harmonise(n("C"), mode, level);
        expect(h).toHaveLength(7);
        for (const x of h) expect(x.intervals).toHaveLength(level === "ninth" ? 5 : level === "eleventh" ? 6 : 7);
      }
    }
  });

  test("harmonise with an invalid scale id or level returns [] and does not throw", () => {
    for (const bad of ["pentatonic-major", "blues", "constructor", "__proto__", "bogus"]) {
      expect(harmonise(n("C"), bad as never, "triad")).toEqual([]);
    }
    expect(harmonise(n("C"), "ionian", "bogus" as never)).toEqual([]);
    expect(harmonise(n("C"), "ionian", "constructor" as never)).toEqual([]);
  });

  test("the chord table is deeply frozen: mutation throws and later calls are unaffected", () => {
    expect(Object.isFrozen(CHORDS)).toBe(true);
    expect(Object.isFrozen(CHORDS.maj)).toBe(true);
    expect(Object.isFrozen(CHORDS["7"].intervals)).toBe(true);
    expect(Object.isFrozen(CHORDS.maj7.optional)).toBe(true);
    expect(() => (CHORDS["7"].intervals as number[]).push(9)).toThrow(TypeError);
    expect(() => {
      (CHORDS["7"].intervals as number[])[3] = 11;
    }).toThrow(TypeError);
    expect(() => {
      (CHORDS as Record<string, unknown>).maj = undefined;
    }).toThrow(TypeError);
    expect(() => (CHORDS.maj7.optional as number[]).pop()).toThrow(TypeError);
    expect(chordPcs(sym("C", "7"))).toEqual([0, 4, 7, 10]);
    const r = nameChord([0, 4, 7, 10]);
    expect(r.ok && r.value.best.chord).toEqual(sym("C", "7"));
  });

  test("nameChord drops non-finite and non-integer pitch classes and normalises integers mod 12", () => {
    const pcs = (xs: number[]): PitchClass[] => xs as PitchClass[];
    expect(nameChord(pcs([Number.NaN, 0, 4]))).toEqual(nameChord(pcs([0, 4])));
    expect(nameChord(pcs([Number.NaN, 0]))).toMatchObject({ ok: false, reason: "too-few-tones" });
    expect(nameChord(pcs([Number.POSITIVE_INFINITY, 0, 4, 7]))).toMatchObject({ ok: true });
    expect(nameChord(pcs([0.4, 4.6, 7]))).toMatchObject({ ok: false, reason: "too-few-tones" });
    const wrapped = nameChord(pcs([12, 16, -5]));
    expect(wrapped.ok && wrapped.value.best.chord).toEqual(sym("C", "maj"));
    const badBass = nameChord([0, 4, 7], { bass: Number.NaN as PitchClass });
    expect(badBass.ok && badBass.value.best.chord).toEqual(sym("C", "maj"));
  });

  test("parseChord rejects whitespace anywhere and a lowercase bass", () => {
    for (const text of [" C7", "C7 ", "C 7", "C7/ E", "C7 /E", "C\t7", "C7/E "]) {
      expect(parseChord(text).ok).toBe(false);
    }
    expect(parseChord("C/e")).toMatchObject({ ok: false, reason: "unrecognised-bass" });
    expect(parseChord("C7/Eb")).toMatchObject({ ok: true });
  });

  test("TH-CH-5 nameChord({C,E,G}, bass E) gives C/E; {C,E,Bb} gives C7 (no fifth)", () => {
    const a = nameChord([0, 4, 7], { bass: 4 });
    expect(a.ok).toBe(true);
    if (!a.ok) return;
    expect(a.value.best.chord).toEqual(sym("C", "maj", "E"));
    expect(a.value.best.match).toBe("inversion");

    const b = nameChord([0, 4, 10]);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.value.best.chord).toEqual(sym("C", "7"));
    expect(b.value.best.match).toBe("no-fifth");
  });

  test("TH-CH-5 nameChord prefers exact over no-fifth over inversion and fails on too few tones", () => {
    const r = nameChord([0, 4, 7, 9], { bass: 9 });
    expect(r.ok && r.value.best.chord).toEqual(sym("A", "m7"));
    expect(r.ok && r.value.alternatives.some((c) => c.match === "inversion" && c.chord.quality === "6")).toBe(true);
    expect(nameChord([0])).toMatchObject({ ok: false, reason: "too-few-tones" });
    expect(nameChord([0, 1])).toMatchObject({ ok: false, reason: "no-candidates" });
    const inKey = nameChord([10, 2, 5], { key: key("F", "ionian") });
    expect(inKey.ok && inKey.value.best.chord.root).toEqual(n("Bb"));
  });

  test("TH-CH-6 romanNumeral(C major, Bb) gives bVII; (A minor, E) gives V", () => {
    const bVII = romanNumeral(key("C", "ionian"), sym("Bb", "maj"));
    expect(bVII).toEqual({ text: "bVII", degree: 7, accidental: -1, case: "upper", mark: "" });
    const V = romanNumeral(key("A", "aeolian"), sym("E", "maj"));
    expect(V).toEqual({ text: "V", degree: 5, accidental: 0, case: "upper", mark: "" });
    expect(romanNumeral(key("A", "aeolian"), sym("G", "maj")).text).toBe("bVII");
    expect(romanNumeral(key("A", "aeolian"), sym("C", "maj")).text).toBe("bIII");
    expect(romanNumeral(key("C", "ionian"), sym("B", "dim")).text).toBe("vii°");
    expect(romanNumeral(key("C", "ionian"), sym("Eb", "aug")).text).toBe("bIII+");
    expect(romanNumeral(key("C", "ionian"), sym("D", "m7"))).toMatchObject({ text: "ii7", case: "lower" });
  });

  test("TH-CH-7 chord pitch-class sets equal Tonal's for every quality and root (oracle)", () => {
    expect(Object.keys(CHORDS).sort()).toEqual([...QUALITY_IDS].sort());
    for (const q of QUALITY_IDS) {
      expect(CHORDS[q].id).toBe(q);
      for (const root of ROOTS) {
        const ours = sortedPcs(chordPcs(sym(root, q)));
        expect(ours, `${root}${q}`).toEqual(oracleChordPcs(root + TONAL_SUFFIX[q]));
      }
    }
  });

  test("TH-CH-8 harmonising melodic minor yields mMaj7 on i and m7b5 on vi", () => {
    const h = harmonise(n("C"), "melodic-minor", "seventh");
    expect(h[0]?.chord).toEqual(sym("C", "mMaj7"));
    expect(h[5]?.chord).toEqual(sym("A", "m7b5"));
  });

  test.each(TOKENS)("parse token %j gives quality %s", (token, quality) => {
    expect(parseChord(`C${token}`)).toEqual({ ok: true, value: { root: n("C"), quality } });
    expect(parseChord(`Eb${token}/G`)).toEqual({ ok: true, value: { root: n("Eb"), quality, bass: n("G") } });
  });

  // Common written spellings of a quality we already have; none drops or adds a tone.
  test.each<[string, ChordQualityId]>([
    ["7M", "maj7"],
    ["M7", "maj7"],
    ["M9", "maj9"],
    ["m7M", "mMaj7"],
    ["mM7", "mMaj7"],
    ["sus", "sus4"],
    ["7sus", "7sus4"],
    ["add2", "add9"],
    ["madd2", "madd9"],
    ["(add9)", "add9"],
    ["m(add9)", "madd9"],
    ["6(9)", "6/9"],
    ["m7(b5)", "m7b5"],
    ["7(b9)", "7b9"],
    ["7(#9)", "7#9"],
    ["7(#11)", "7#11"],
    ["7(b13)", "7b13"],
  ])("parse spelling %j gives quality %s", (token, quality) => {
    expect(parseChord(`C${token}`)).toEqual({ ok: true, value: { root: n("C"), quality } });
    expect(parseChord(`Eb${token}/G`)).toEqual({ ok: true, value: { root: n("Eb"), quality, bass: n("G") } });
  });

  test("a spelling with no matching quality stays unrecognised, never folded to a near one", () => {
    for (const text of ["Em(b6)", "Emb6", "Dadd11", "B7sus2", "Fmaj7(#11)", "Dm9(no5)", "G(5)", "G(no3)", "C(3)"]) {
      expect(parseChord(text), text).toMatchObject({ ok: false, reason: "unrecognised-quality" });
    }
  });

  test("parseChord slash handling and typed failures", () => {
    expect(parseChord("C6/9")).toEqual({ ok: true, value: sym("C", "6/9") });
    expect(parseChord("C6/9/E")).toEqual({ ok: true, value: sym("C", "6/9", "E") });
    expect(parseChord("C6/G")).toEqual({ ok: true, value: sym("C", "6", "G") });
    expect(parseChord("  ")).toMatchObject({ ok: false, reason: "empty-input" });
    expect(parseChord("H7")).toMatchObject({ ok: false, reason: "unrecognised-root" });
    expect(parseChord("Cb#m")).toMatchObject({ ok: false, reason: "unrecognised-root" });
    expect(parseChord("Cfoo")).toMatchObject({ ok: false, reason: "unrecognised-quality" });
    expect(parseChord("C/H")).toMatchObject({ ok: false, reason: "unrecognised-bass" });
  });

  test("chordToneRole names root, third, fifth, seventh and extensions", () => {
    const c7 = sym("C", "7");
    expect([0, 4, 7, 10].map((p) => chordToneRole(c7, p as PitchClass))).toEqual(["root", "third", "fifth", "seventh"]);
    expect(chordToneRole(sym("C", "9"), 2)).toBe("extension");
    expect(chordToneRole(sym("C", "dim7"), 9)).toBe("seventh");
    expect(chordToneRole(sym("C", "m7b5"), 6)).toBe("fifth");
    expect(chordToneRole(sym("C", "sus4"), 5)).toBe("extension");
    expect(chordToneRole(sym("C", "6"), 9)).toBe("extension");
    expect(chordToneRole(sym("C", "7#11"), 6)).toBe("extension");
    expect(chordToneRole(sym("C", "7b13"), 8)).toBe("extension");
    expect(chordToneRole(sym("C", "maj"), 6)).toBeNull();
  });
});

describe("chords properties", () => {
  const rootPc = fc.integer({ min: 0, max: 11 }).map((x) => x as PitchClass);
  const quality = fc.constantFrom(...QUALITY_IDS);
  const noteName = fc.record({
    letter: fc.constantFrom("A", "B", "C", "D", "E", "F", "G" as const),
    accidental: fc.constantFrom(-2, -1, 0, 1, 2 as const),
  }) as fc.Arbitrary<NoteName>;

  // Symmetric chords (dim7, aug) and shared sets (C6 and Am7) have several
  // equally exact roots, so without a bass the symbol need only be among the
  // exact candidates, not necessarily the best one.
  test("nameChord(chordPcs(s)) lists s as an exact candidate", () => {
    fc.assert(
      fc.property(rootPc, quality, (r, q) => {
        const s: ChordSymbol = { root: n(ROOTS[r] ?? "C"), quality: q };
        const res = nameChord(chordPcs(s));
        if (!res.ok) return false;
        return [res.value.best, ...res.value.alternatives].some(
          (c) => pc(c.chord.root) === r && c.chord.quality === q && c.match === "exact",
        );
      }),
      fcParams,
    );
  });

  // With the root as bass every quality is the unique best: no two qualities
  // share a pitch-class set on the same root, so there are no exceptions.
  test("nameChord(chordPcs(s), bass = root) names s as best", () => {
    fc.assert(
      fc.property(rootPc, quality, (r, q) => {
        const s: ChordSymbol = { root: n(ROOTS[r] ?? "C"), quality: q };
        const res = nameChord(chordPcs(s), { bass: r });
        return res.ok && pc(res.value.best.chord.root) === r && res.value.best.chord.quality === q &&
          res.value.best.match === "exact" && res.value.best.chord.bass === undefined;
      }),
      fcParams,
    );
  });

  test("parseChord(format(s)) round trips", () => {
    fc.assert(
      fc.property(noteName, quality, fc.option(noteName, { nil: undefined }), (root, q, bass) => {
        const s: ChordSymbol = bass === undefined ? { root, quality: q } : { root, quality: q, bass };
        const r = parseChord(chordText(s));
        expect(r).toEqual({ ok: true, value: s });
      }),
      fcParams,
    );
  });

  test("chordToneRole gives every chord tone a role and the root 'root'", () => {
    fc.assert(
      fc.property(rootPc, quality, (r, q) => {
        const s: ChordSymbol = { root: n(ROOTS[r] ?? "C"), quality: q };
        const pcs = chordPcs(s);
        return chordToneRole(s, r) === "root" && pcs.every((p) => chordToneRole(s, p) !== null);
      }),
      fcParams,
    );
  });
});
