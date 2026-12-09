import { describe, expect, test } from "vitest";
import type { Key, NoteName, PitchClass, SevenNoteScaleId } from "@gt/contracts";
import { parseNote, pc } from "../../src/notes/index.js";
import { chordPcs, harmonise, nameChord, parseChord, romanNumeral } from "../../src/chords/index.js";

const n = (text: string): NoteName => {
  const r = parseNote(text);
  if (!r.ok) throw new Error(`bad note ${text}`);
  return r.value;
};
const noteText = (x: NoteName): string => `${x.letter}${x.accidental < 0 ? "b".repeat(-x.accidental) : "#".repeat(x.accidental)}`;
const cMajor: Key = { tonic: n("C"), mode: "ionian" };

describe("chordPcs with a slash bass", () => {
  test("a bass that is a chord tone adds nothing", () => {
    const r = parseChord("C/E");
    expect(r.ok && chordPcs(r.value)).toEqual([0, 4, 7]);
  });

  test("a bass outside the chord is appended last", () => {
    const r = parseChord("C/D");
    expect(r.ok && chordPcs(r.value)).toEqual([0, 4, 7, 2]);
    const s = parseChord("G7/F#");
    expect(s.ok && chordPcs(s.value)).toEqual([7, 11, 2, 5, 6]);
  });
});

describe("romanNumeral for spellings more than a semitone off the major scale", () => {
  test("a bb7 (B double flat, sounding A) in C falls back to the pitch: VI", () => {
    const r = romanNumeral(cMajor, { root: n("Bbb"), quality: "maj" });
    expect(r).toMatchObject({ text: "VI", degree: 6, accidental: 0, case: "upper" });
  });

  test("a double-sharp root falls back to the pitch: C## in C is II, minor is lower case", () => {
    expect(romanNumeral(cMajor, { root: n("C##"), quality: "maj" }).text).toBe("II");
    expect(romanNumeral(cMajor, { root: n("C##"), quality: "m" }).text).toBe("ii");
  });

  test("a spelling one semitone off keeps its letter's degree with an accidental", () => {
    expect(romanNumeral(cMajor, { root: n("Bb"), quality: "maj" }).text).toBe("bVII");
    expect(romanNumeral(cMajor, { root: n("F#"), quality: "dim" }).text).toBe("#iv°");
  });
});

describe("harmonise edge cases", () => {
  test("a scale that is not seven notes returns an empty list", () => {
    expect(harmonise(n("C"), "major-pentatonic" as unknown as SevenNoteScaleId, "triad")).toEqual([]);
  });

  test("unknown scale id and unknown level return an empty list", () => {
    expect(harmonise(n("C"), "toString" as unknown as SevenNoteScaleId, "triad")).toEqual([]);
    expect(harmonise(n("C"), "ionian", "toString" as never)).toEqual([]);
  });

  test("a triad stack with no quality name has a null chord and a numeral from its third and fifth", () => {
    const stacks = harmonise(n("C"), "double-harmonic", "triad");
    expect(stacks).toHaveLength(7);
    const unnamed = stacks.filter((h) => h.chord === null);
    expect(unnamed.length).toBeGreaterThan(0);
    for (const h of unnamed) {
      const third = h.intervals[1];
      expect(h.numeral.text).not.toBe("");
      expect(h.numeral.case).toBe(third === 3 ? "lower" : "upper");
      // No quality suffix on a stack that has no quality.
      expect(h.numeral.text.toLowerCase()).toBe(
        `${h.numeral.accidental < 0 ? "b" : h.numeral.accidental > 0 ? "#" : ""}${["i", "ii", "iii", "iv", "v", "vi", "vii"][h.numeral.degree - 1]}${h.numeral.mark}`,
      );
    }
  });
});

describe("nameChord when the chord spelling needs more than a double accidental", () => {
  test("an inversion in a double-sharp key takes its bass spelling from the key", () => {
    const k: Key = { tonic: n("C##"), mode: "ionian" };
    const set: PitchClass[] = [2, 6, 10];
    const r = nameChord(set, { key: k, bass: 10 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const all = [r.value.best, ...r.value.alternatives];
    expect(all).toHaveLength(3);
    for (const cand of all) {
      expect(cand.chord.quality).toBe("aug");
      if (pc(cand.chord.root) === 10) {
        expect(cand.chord.bass).toBeUndefined();
      } else {
        expect(cand.match).toBe("inversion");
        expect(cand.chord.bass && noteText(cand.chord.bass)).toBe("A#");
      }
    }
  });
});
