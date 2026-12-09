import { describe, expect, test } from "vitest";
import type { ChordDef, Key, NoteName, PitchClass, ScaleDef } from "@gt/contracts";
import { parseNote, pc, spell, spellChord, spellScale, transposeNote } from "../../src/notes/index.js";
import { CHORDS } from "../../src/chords/index.js";
import { SCALES } from "../../src/scales/index.js";

const n = (text: string): NoteName => {
  const r = parseNote(text);
  if (!r.ok) throw new Error(`bad note ${text}`);
  return r.value;
};
const noteText = (x: NoteName): string => `${x.letter}${x.accidental < 0 ? "b".repeat(-x.accidental) : "#".repeat(x.accidental)}`;
const texts = (r: { ok: boolean; value?: NoteName[] }): string[] => (r.value ?? []).map(noteText);
const custom = (intervals: number[]): ChordDef => ({ ...CHORDS.maj, intervals });
const customScale = (intervals: number[]): ScaleDef => ({ ...SCALES["minor-pentatonic"], intervals });

describe("parseNote accidental runs", () => {
  test.each([
    ["C#", "C#"],
    ["C♯", "C#"],
    ["Cx", "C##"],
    ["C𝄪", "C##"],
    ["Cb", "Cb"],
    ["C♭", "Cb"],
    ["C𝄫", "Cbb"],
    ["Cbb", "Cbb"],
    ["C##", "C##"],
    ["c♮", "C"],
    ["bb", "Bb"],
  ])("%s parses as %s", (text, expected) => {
    const r = parseNote(text);
    expect(r.ok && noteText(r.value)).toBe(expected);
  });

  test("a net accidental beyond a double is rejected", () => {
    for (const bad of ["C###", "Cxx", "C𝄪#", "Cbbb", "C𝄫b", "C𝄫𝄫"]) {
      expect(parseNote(bad)).toMatchObject({ ok: false, reason: "unrecognised-note" });
    }
  });

  test("mixed sharps and flats are rejected", () => {
    expect(parseNote("C#b")).toMatchObject({ ok: false, reason: "unrecognised-note" });
    expect(parseNote("Cb#")).toMatchObject({ ok: false, reason: "unrecognised-note" });
  });

  test("a natural sign must stand alone", () => {
    expect(parseNote("C♮")).toMatchObject({ ok: true });
    expect(parseNote("C♮♮")).toMatchObject({ ok: false, reason: "unrecognised-note" });
    expect(parseNote("C#♮")).toMatchObject({ ok: false, reason: "unrecognised-note" });
    expect(parseNote("C♮#")).toMatchObject({ ok: false, reason: "unrecognised-note" });
  });

  test("a character that is not an accidental is rejected, blank is empty-input, non-letters fail", () => {
    expect(parseNote("C!")).toMatchObject({ ok: false, reason: "unrecognised-note" });
    expect(parseNote("Cz")).toMatchObject({ ok: false, reason: "unrecognised-note" });
    expect(parseNote("   ")).toMatchObject({ ok: false, reason: "empty-input" });
    expect(parseNote("H")).toMatchObject({ ok: false, reason: "unrecognised-note" });
  });
});

describe("spellScale", () => {
  test("an empty, non-zero-start or non-integer interval list is an invalid-definition", () => {
    expect(spellScale(n("C"), customScale([]))).toMatchObject({ ok: false, reason: "invalid-definition" });
    expect(spellScale(n("C"), customScale([1, 2, 4]))).toMatchObject({ ok: false, reason: "invalid-definition" });
    expect(spellScale(n("C"), customScale([0, 2.5, 7]))).toMatchObject({ ok: false, reason: "invalid-definition" });
    expect(spellScale(n("C"), customScale([0, -2, 7]))).toMatchObject({ ok: false, reason: "invalid-definition" });
  });

  test("a seven-note scale that needs a triple accidental is unspellable", () => {
    expect(spellScale(n("G##"), SCALES.ionian)).toMatchObject({ ok: false, reason: "unspellable" });
    expect(spellScale(n("Gbb"), SCALES.aeolian)).toMatchObject({ ok: false, reason: "unspellable" });
  });

  test("a non-seven-note scale on a flat tonic uses flats, on a sharp tonic uses sharps", () => {
    expect(texts(spellScale(n("Bb"), SCALES["minor-pentatonic"]))).toEqual(["Bb", "Db", "Eb", "F", "Ab"]);
    expect(texts(spellScale(n("F#"), SCALES["minor-pentatonic"]))).toEqual(["F#", "A", "B", "C#", "E"]);
  });

  test("a non-seven-note scale on a natural tonic follows the tonic's key signature", () => {
    expect(texts(spellScale(n("F"), SCALES["minor-pentatonic"]))).toEqual(["F", "Ab", "Bb", "C", "Eb"]);
    expect(texts(spellScale(n("D"), SCALES["major-pentatonic"]))).toEqual(["D", "E", "F#", "A", "B"]);
  });
});

describe("spellChord by interval number", () => {
  const root = n("C");
  const spelled = (intervals: number[], r: NoteName = root): string[] => texts(spellChord(r, custom(intervals)));

  test("alterations take the letter their interval number implies", () => {
    expect(spelled(CHORDS.aug.intervals)).toEqual(["C", "E", "G#"]);
    expect(spelled(CHORDS["7b9"].intervals)).toEqual(["C", "E", "G", "Bb", "Db"]);
    expect(spelled(CHORDS["7#9"].intervals)).toEqual(["C", "E", "G", "Bb", "D#"]);
    expect(spelled(CHORDS["7#11"].intervals)).toEqual(["C", "E", "G", "Bb", "F#"]);
    expect(spelled(CHORDS["7b13"].intervals)).toEqual(["C", "E", "Bb", "Ab"]);
    expect(spelled(CHORDS["7alt"].intervals)).toEqual(["C", "E", "G#", "Bb", "D#"]);
    expect(spelled(CHORDS.dim7.intervals)).toEqual(["C", "Eb", "Gb", "Bbb"]);
    expect(spelled(CHORDS["6/9"].intervals)).toEqual(["C", "E", "G", "A", "D"]);
  });

  test("a tritone with no fifth is a flat fifth; with a fifth it is a sharp eleventh", () => {
    expect(spelled([0, 3, 6])).toEqual(["C", "Eb", "Gb"]);
    expect(spelled([0, 4, 6, 7])).toEqual(["C", "E", "F#", "G"]);
  });

  test("an eighth semitone with no fifth and no major third is a b6", () => {
    expect(spelled([0, 3, 8])).toEqual(["C", "Eb", "Ab"]);
  });

  test("an eighth semitone beside a perfect fifth is a b6", () => {
    expect(spelled([0, 7, 8])).toEqual(["C", "G", "Ab"]);
  });

  test("a b9 and an octave-up tones use the same rule", () => {
    expect(spelled([0, 1])).toEqual(["C", "Db"]);
    expect(spelled([0, 2])).toEqual(["C", "D"]);
    expect(spelled([0, 5, 12])).toEqual(["C", "F", "C"]);
  });

  test("an empty, non-zero-start or non-integer interval list is an invalid-definition", () => {
    for (const bad of [[], [1, 4, 7], [0, 4.5, 7], [0, -3]]) {
      expect(spellChord(root, custom(bad))).toMatchObject({ ok: false, reason: "invalid-definition" });
    }
  });

  test("a chord that needs a triple accidental is unspellable", () => {
    expect(spellChord(n("C##"), CHORDS.aug)).toMatchObject({ ok: false, reason: "unspellable" });
    expect(spellChord(n("Gbb"), CHORDS.dim7)).toMatchObject({ ok: false, reason: "unspellable" });
  });
});

describe("spell and transposeNote outside the usual domain", () => {
  const cMajor: Key = { tonic: n("C"), mode: "ionian" };

  test("non-finite input falls back to C", () => {
    expect(noteText(spell(cMajor, Number.NaN as PitchClass))).toBe("C");
    expect(noteText(spell(cMajor, Infinity as PitchClass))).toBe("C");
    expect(noteText(transposeNote(n("D"), Number.NaN, cMajor))).toBe("C");
  });

  test("a key whose scale cannot be spelled still spells chromatic notes in the tonic's direction", () => {
    const sharpKey: Key = { tonic: n("B##"), mode: "ionian" };
    const flatKey: Key = { tonic: n("Dbb"), mode: "ionian" };
    expect(noteText(spell(sharpKey, 1))).toBe("C#");
    expect(noteText(spell(flatKey, 1))).toBe("Db");
  });

  test("a mode that is not a key mode uses the tonic's accidental for direction", () => {
    const flat = { tonic: n("Bb"), mode: "major-pentatonic" } as unknown as Key;
    const sharp = { tonic: n("F#"), mode: "major-pentatonic" } as unknown as Key;
    const natural = { tonic: n("G"), mode: "bogus" } as unknown as Key;
    expect(noteText(spell(flat, 1))).toBe("Db");
    expect(noteText(spell(sharp, 1))).toBe("C#");
    expect(noteText(spell(natural, 1))).toBe("C#");
    expect(pc(spell(flat, 6))).toBe(6);
  });
});
