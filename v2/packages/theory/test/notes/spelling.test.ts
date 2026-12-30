import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import type { ChordDef, Key, KeyMode, Letter, NoteName, PitchClass, ScaleDef } from "@gt/contracts";
import {
  parseNote,
  pc,
  preferFlats,
  spell,
  spellChord,
  spellScale,
  spellingKey,
  transposeNote,
} from "../../src/notes/index.js";
import { SCALES } from "../../src/scales/catalogue.js";

function scaleDef(id: ScaleDef["id"], intervals: number[]): ScaleDef {
  return { id, name: id, aliases: [], intervals };
}
const IONIAN = scaleDef("ionian", [0, 2, 4, 5, 7, 9, 11]);
const MIXOLYDIAN = scaleDef("mixolydian", [0, 2, 4, 5, 7, 9, 10]);
const MINOR_PENT = scaleDef("minor-pentatonic", [0, 3, 5, 7, 10]);
const MAJOR_TRIAD: ChordDef = { id: "maj", symbol: "", intervals: [0, 4, 7], family: "major" };
const DOM7: ChordDef = { id: "7", symbol: "7", intervals: [0, 4, 7, 10], family: "dominant" };

function n(letter: Letter, accidental: NoteName["accidental"] = 0): NoteName {
  return { letter, accidental };
}
function text(notes: NoteName[]): string {
  return notes
    .map((x) => x.letter + (x.accidental > 0 ? "#".repeat(x.accidental) : "b".repeat(-x.accidental)))
    .join(" ");
}
function scaleText(tonic: NoteName, def: ScaleDef): string {
  const r = spellScale(tonic, def);
  if (!r.ok) throw new Error(`spellScale failed: ${r.reason}`);
  return text(r.value);
}

describe("spelling", () => {
  test("TH-SP-1 E major spells E F# G# A B C# D#", () => {
    expect(scaleText(n("E"), IONIAN)).toBe("E F# G# A B C# D#");
  });
  test("TH-SP-2 F major spells F G A Bb C D E", () => {
    expect(scaleText(n("F"), IONIAN)).toBe("F G A Bb C D E");
  });
  test("TH-SP-3 F# major contains E#, not F", () => {
    const s = scaleText(n("F", 1), IONIAN);
    expect(s).toBe("F# G# A# B C# D# E#");
    expect(s.split(" ")).not.toContain("F");
  });
  test("TH-SP-4 F Mixolydian contains Eb, not D#", () => {
    const parts = scaleText(n("F"), MIXOLYDIAN).split(" ");
    expect(parts).toContain("Eb");
    expect(parts).not.toContain("D#");
  });
  test("TH-SP-5 Db is preferred over C# for the major key on pitch class 1", () => {
    expect(preferFlats(1, IONIAN)).toBe(true);
    const key: Key = { tonic: n("D", -1), mode: "ionian" };
    expect(spell(key, 1)).toEqual(n("D", -1));
    // Out of key, a flat-signature key spells black keys with flats.
    expect(spell({ tonic: n("F"), mode: "ionian" }, 3)).toEqual(n("E", -1));
  });
  test("TH-SP-6 Ab major triad spells Ab C Eb, never G# C D#", () => {
    const r = spellChord(n("A", -1), MAJOR_TRIAD);
    expect(r.ok && text(r.value)).toBe("Ab C Eb");
  });
  test("TH-SP-6 chord tones follow interval numbers (b7 is a seventh)", () => {
    const r = spellChord(n("C", 1), DOM7);
    expect(r.ok && text(r.value)).toBe("C# E# G# B");
  });
  test("TH-SP-7 A minor pentatonic spells A C D E G; Eb minor pentatonic uses flats", () => {
    expect(scaleText(n("A"), MINOR_PENT)).toBe("A C D E G");
    expect(scaleText(n("E", -1), MINOR_PENT)).toBe("Eb Gb Ab Bb Db");
  });
  test("TH-SP-8 parseNote accepts F#, Gb, f♯ and rejects H with a typed failure", () => {
    expect(parseNote("F#")).toEqual({ ok: true, value: n("F", 1) });
    expect(parseNote("Gb")).toEqual({ ok: true, value: n("G", -1) });
    expect(parseNote("f♯")).toEqual({ ok: true, value: n("F", 1) });
    expect(parseNote("bb")).toEqual({ ok: true, value: n("B", -1) });
    const bad = parseNote("H");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toBe("unrecognised-note");
    const empty = parseNote("  ");
    expect(empty.ok === false && empty.reason).toBe("empty-input");
  });
  test("TH-SP-8 pc maps names to pitch classes", () => {
    expect(pc(n("B", 1))).toBe(0);
    expect(pc(n("C", -1))).toBe(11);
    expect(pc(n("F", 1))).toBe(6);
  });
});

const letterArb = fc.constantFrom<Letter>("A", "B", "C", "D", "E", "F", "G");
const noteArb = fc.record({
  letter: letterArb,
  accidental: fc.constantFrom<NoteName["accidental"]>(-1, 0, 1),
});
const modeArb = fc.constantFrom<KeyMode>(
  "ionian",
  "dorian",
  "phrygian",
  "lydian",
  "mixolydian",
  "aeolian",
  "locrian",
  "melodic-minor",
  "harmonic-minor",
  "double-harmonic",
);
const keyArb = fc.record({ tonic: noteArb, mode: modeArb });
const pcArb = fc.integer({ min: 0, max: 11 }).map((x) => x as PitchClass);

describe("the key that names the notes of a scale", () => {
  const names = (tonic: string, mode: KeyMode, scale: keyof typeof SCALES): string => {
    const t = parseNote(tonic);
    if (!t.ok) throw new Error("not a note");
    const key = spellingKey({ tonic: t.value, mode }, scale);
    const notes = SCALES[scale].intervals.map((i) => spell(key, ((pc(t.value) + i) % 12) as PitchClass));
    return notes.map((n) => `${n.letter}${n.accidental === 1 ? "#" : n.accidental === -1 ? "b" : ""}`).join(" ");
  };

  test("goes by the scale where the mode of the key does not hold it", () => {
    expect(names("D", "aeolian", "ionian")).toBe("D E F# G A B C#");
    expect(names("D", "aeolian", "major-pentatonic")).toBe("D E F# A B");
    expect(names("C", "ionian", "minor-pentatonic")).toBe("C Eb F G Bb");
    expect(names("A", "aeolian", "minor-pentatonic")).toBe("A C D E G");
  });
});

describe("spelling properties", () => {
  test("TH-SP-prop pc(spell(key, x)) === x for every key and pitch class", () => {
    fc.assert(
      fc.property(keyArb, pcArb, (key, x) => pc(spell(key, x)) === x),
      fcParams,
    );
  });
  test("TH-SP-prop transposeNote round-trips pitch class", () => {
    fc.assert(
      fc.property(noteArb, fc.integer({ min: -48, max: 48 }), keyArb, (note, k, key) => {
        const there = transposeNote(note, k, key);
        const back = transposeNote(there, -k, key);
        return pc(back) === pc(note);
      }),
      fcParams,
    );
  });
  test("TH-SP-prop accidentals stay within -2..2", () => {
    fc.assert(
      fc.property(keyArb, pcArb, noteArb, (key, x, note) => {
        const a = spell(key, x).accidental;
        const t = transposeNote(note, 7, key).accidental;
        return a >= -2 && a <= 2 && t >= -2 && t <= 2;
      }),
      fcParams,
    );
  });
  test("TH-SP-prop spelled seven-note scales use one letter per degree", () => {
    fc.assert(
      fc.property(noteArb, (tonic) => {
        const r = spellScale(tonic, IONIAN);
        if (!r.ok) return true;
        return (
          new Set(r.value.map((x) => x.letter)).size === 7 &&
          r.value.every((x) => Math.abs(x.accidental) <= 2)
        );
      }),
      fcParams,
    );
  });
  test("spell and spellScale return fresh objects", () => {
    const key: Key = { tonic: n("C"), mode: "ionian" };
    const a = spell(key, 1);
    (a as { letter: Letter }).letter = "G";
    expect(spell(key, 1)).toEqual(n("C", 1));
    const r = spellScale(n("C"), MINOR_PENT);
    if (!r.ok) throw new Error("spellScale failed");
    for (const x of r.value) (x as { letter: Letter }).letter = "G";
    const again = spellScale(n("C"), MINOR_PENT);
    expect(again.ok && text(again.value)).toBe("C Eb F G Bb");
    const tonic = n("D");
    const s2 = spellScale(tonic, MINOR_PENT);
    expect(s2.ok && s2.value[0]).not.toBe(tonic);
  });
  test("spell reduces finite pitch classes modulo 12", () => {
    const key: Key = { tonic: n("C"), mode: "ionian" };
    expect(spell(key, 13 as PitchClass)).toEqual(spell(key, 1));
    expect(spell(key, -1 as PitchClass)).toEqual(spell(key, 11));
  });
  test("parseNote rejects mixed accidental runs", () => {
    for (const t of ["C#b#", "C#b", "Cb#", "C♮#"]) {
      const r = parseNote(t);
      expect(r.ok === false && r.reason).toBe("unrecognised-note");
    }
    expect(parseNote("C##")).toEqual({ ok: true, value: n("C", 2) });
  });
  test("spellChord of C dim7 spells C Eb Gb Bbb", () => {
    const dim7: ChordDef = { id: "dim7", symbol: "dim7", intervals: [0, 3, 6, 9], family: "diminished" };
    const r = spellChord(n("C"), dim7);
    expect(r.ok && text(r.value)).toBe("C Eb Gb Bbb");
  });
});
