import { describe, expect, test } from "vitest";
import type { ChordQualityId, ChordSymbol, Key, NoteName, ProgressionPreset } from "@gt/contracts";
import { parseNote, pc } from "../../src/notes/index.js";
import { scalePcs } from "../../src/scales/index.js";
import { parseChord } from "../../src/chords/index.js";
import { capoChart, detectKey, resolvePreset, scalesForChord, transposeProgression } from "../../src/harmony/index.js";
import { mod12, plainName, shiftNote, toPc } from "../../src/harmony/shared.js";

const n = (text: string): NoteName => {
  const r = parseNote(text);
  if (!r.ok) throw new Error(`bad note ${text}`);
  return r.value;
};
const c = (text: string): ChordSymbol => {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`bad chord ${text}`);
  return r.value;
};
const noteText = (x: NoteName): string => `${x.letter}${x.accidental < 0 ? "b".repeat(-x.accidental) : "#".repeat(x.accidental)}`;
const key = (tonic: string, mode: Key["mode"]): Key => ({ tonic: n(tonic), mode });

describe("harmony shared helpers", () => {
  test("mod12 and toPc wrap negatives and round", () => {
    expect(mod12(-1)).toBe(11);
    expect(mod12(24)).toBe(0);
    expect(toPc(13.4)).toBe(1);
    expect(toPc(-0.4 - 12)).toBe(0);
  });

  test("shiftNote spells by letter arithmetic and wraps large offsets to flats", () => {
    expect(shiftNote(n("C"), 2, 4)).toEqual(n("E"));
    expect(shiftNote(n("C"), 1, 1)).toEqual(n("Db"));
    expect(shiftNote(n("E"), -1, -1)).toEqual(n("D#"));
  });

  test("shiftNote returns undefined when more than a double accidental is needed", () => {
    expect(shiftNote(n("C"), 0, 7)).toBeUndefined();
    expect(shiftNote(n("C"), 0, 3)).toBeUndefined();
    expect(shiftNote(n("B##"), 2, 4)).toBeUndefined();
  });

  test("plainName gives naturals, and flat or sharp names for black keys", () => {
    expect(plainName(0, true)).toEqual(n("C"));
    expect(plainName(11, false)).toEqual(n("B"));
    expect(plainName(1, true)).toEqual(n("Db"));
    expect(plainName(1, false)).toEqual(n("C#"));
    expect(plainName(13, false)).toEqual(n("C#"));
    expect(plainName(-2, true)).toEqual(n("Bb"));
  });
});

describe("detectKey evidence handling", () => {
  test("empty chord list and empty pitch-class list have no candidates", () => {
    expect(detectKey({ kind: "chords", chords: [] })).toMatchObject({ ok: false, reason: "no-candidates" });
    expect(detectKey({ kind: "pitch-classes", pitchClasses: [] })).toMatchObject({ ok: false, reason: "no-candidates" });
  });

  test("pitch classes whose weights are all non-positive or non-finite are no evidence", () => {
    const r = detectKey({ kind: "pitch-classes", pitchClasses: [0, 4, 7], weights: [0, -3, Number.NaN] });
    expect(r).toMatchObject({ ok: false, reason: "no-candidates" });
  });

  test("a zero, negative or NaN weight drops that pitch class; missing weights count 1", () => {
    const base = detectKey({ kind: "pitch-classes", pitchClasses: [0, 2, 4, 5, 7, 9, 11] });
    for (const bad of [0, -2, Number.NaN, Infinity]) {
      const r = detectKey({
        kind: "pitch-classes",
        pitchClasses: [0, 2, 4, 5, 7, 9, 11, 1],
        weights: [1, 1, 1, 1, 1, 1, 1, bad],
      });
      if (bad === Infinity) {
        expect(r.ok).toBe(true);
        continue;
      }
      expect(r).toEqual(base);
    }
  });

  test("a single pitch class gives one anchor and still ranks keys that contain it", () => {
    const r = detectKey({ kind: "pitch-classes", pitchClasses: [0] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toHaveLength(3);
    const scores = r.value.map((x) => x.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  test("a minor first and last chord anchors the minor key over its relative major", () => {
    const r = detectKey({ kind: "chords", chords: ["Am", "F", "C", "G", "Am"].map(c) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]?.key.mode).toBe("aeolian");
    expect(noteText(r.value[0]?.key.tonic ?? n("C"))).toBe("A");
  });

  test("a first and last chord with no third (power chords) anchors on the root only", () => {
    const r = detectKey({ kind: "chords", chords: ["C5", "F5", "G5", "C5"].map(c) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]?.key.mode).toBe("ionian");
    expect(noteText(r.value[0]?.key.tonic ?? n("A"))).toBe("C");
  });

  test("a suspended chord at both ends carries no third", () => {
    const r = detectKey({ kind: "chords", chords: ["Dsus4", "G", "Dsus2"].map(c) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toHaveLength(3);
  });
});

describe("scalesForChord keys without a parent scale", () => {
  const hungarian = key("A", "hungarian-minor");

  test("a chord on the tonic of a parentless key offers that scale as a mode candidate", () => {
    const out = scalesForChord(c("Am"), hungarian);
    const own = out.filter((x) => x.source.kind === "mode" && x.source.scale === "hungarian-minor");
    expect(own).toHaveLength(1);
    expect(own[0]?.containsChordTones).toBe(true);
    expect(own[0]?.parentKey).toEqual(hungarian);
  });

  test("a chord off the tonic of a parentless key gets no candidate of the key's own mode", () => {
    const out = scalesForChord(c("Dm"), hungarian);
    expect(out.some((x) => x.source.kind === "mode" && x.source.scale === "hungarian-minor")).toBe(false);
    expect(out.length).toBeGreaterThan(0);
  });

  test("pentatonic and arpeggio candidates are tagged with the parentless key itself", () => {
    const out = scalesForChord(c("Am"), hungarian);
    for (const cand of out.filter((x) => x.source.kind !== "mode")) expect(cand.parentKey).toEqual(hungarian);
  });

  test("double-harmonic key on its tonic also lists its own scale", () => {
    const out = scalesForChord(c("C"), key("C", "double-harmonic"));
    expect(out.some((x) => x.source.kind === "mode" && x.source.scale === "double-harmonic")).toBe(true);
  });
});

describe("scalesForChord pentatonic and parent tagging", () => {
  test("a chord with a minor third and no major third takes the minor pentatonic, others the major", () => {
    const cMajor = key("C", "ionian");
    const minor = scalesForChord(c("Am7"), cMajor).find((x) => x.source.kind === "pentatonic");
    expect(minor?.source).toEqual({ kind: "pentatonic", scale: "minor-pentatonic" });
    const major = scalesForChord(c("G7"), cMajor).find((x) => x.source.kind === "pentatonic");
    expect(major?.source).toEqual({ kind: "pentatonic", scale: "major-pentatonic" });
    const sus = scalesForChord(c("Gsus4"), cMajor).find((x) => x.source.kind === "pentatonic");
    expect(sus?.source).toEqual({ kind: "pentatonic", scale: "major-pentatonic" });
  });

  test("every mode candidate's parent key holds the same pitch classes as the candidate, for double-accidental roots", () => {
    const keys: Key[] = [key("C", "ionian"), key("A", "hungarian-minor"), key("F#", "dorian")];
    for (const k of keys) {
      for (const letter of ["C", "D", "E", "F", "G", "A", "B"]) {
        for (const acc of ["bb", "b", "", "#", "##"]) {
          const root = n(`${letter}${acc}`);
          for (const cand of scalesForChord({ root, quality: "maj" }, k)) {
            if (cand.source.kind !== "mode") continue;
            const own = [...scalePcs(pc(root), cand.source.scale)].sort((a, b) => a - b);
            const parent = [...scalePcs(pc(cand.parentKey.tonic), cand.parentKey.mode)].sort((a, b) => a - b);
            expect(parent).toEqual(own);
          }
        }
      }
    }
  });
});

describe("resolvePreset failure and quality selection", () => {
  const cMajor = key("C", "ionian");
  const base = (over: Partial<ProgressionPreset>): ProgressionPreset => ({
    id: "t",
    name: "t",
    degrees: [{ degree: 1 }, { degree: 4 }, { degree: 5 }],
    ...over,
  });
  const roots = (r: ReturnType<typeof resolvePreset>): string[] =>
    r.ok ? r.value.map((x) => `${noteText(x.root)}:${x.quality}`) : [];

  test("length-mismatch when qualities is not one per degree", () => {
    expect(resolvePreset(base({ qualities: ["maj", "maj"] }), cMajor)).toMatchObject({ ok: false, reason: "length-mismatch" });
  });

  test("length-mismatch on minorQualities is reported even in a major key that does not use it", () => {
    const p = base({ qualities: ["maj", "maj", "maj"], minorQualities: ["m"] });
    expect(resolvePreset(p, cMajor)).toMatchObject({ ok: false, reason: "length-mismatch" });
  });

  test("length-mismatch when bars is not one per degree; a matching bars list is accepted", () => {
    expect(resolvePreset(base({ bars: [2, 2] }), cMajor)).toMatchObject({ ok: false, reason: "length-mismatch" });
    expect(resolvePreset(base({ bars: [2, 2, 4] }), cMajor).ok).toBe(true);
  });

  test("a preset with no qualities takes the diatonic triad on each root", () => {
    expect(roots(resolvePreset(base({}), cMajor))).toEqual(["C:maj", "F:maj", "G:maj"]);
    expect(roots(resolvePreset(base({}), key("A", "aeolian")))).toEqual(["A:m", "D:m", "E:m"]);
    const vii = base({ degrees: [{ degree: 2 }, { degree: 7 }] });
    expect(roots(resolvePreset(vii, cMajor))).toEqual(["D:m", "B:dim"]);
  });

  test("an explicit 'diatonic' entry mixes with fixed qualities", () => {
    const p = base({ qualities: ["diatonic", "7", "diatonic"] });
    expect(roots(resolvePreset(p, cMajor))).toEqual(["C:maj", "F:7", "G:maj"]);
  });

  test("a diatonic step whose root is outside the key's scale is non-diatonic-degree", () => {
    const p = base({ degrees: [{ degree: 7, accidental: -1 }] });
    expect(resolvePreset(p, cMajor)).toMatchObject({ ok: false, reason: "non-diatonic-degree" });
    const ok = base({ degrees: [{ degree: 7, accidental: -1 }], qualities: ["maj"] });
    expect(roots(resolvePreset(ok, cMajor))).toEqual(["Bb:maj"]);
  });

  test("minorQualities are used in modes with a minor third, qualities otherwise", () => {
    const p = base({ qualities: ["maj", "maj", "maj"], minorQualities: ["m", "m", "m"] });
    expect(roots(resolvePreset(p, key("D", "dorian")))).toEqual(["D:m", "G:m", "A:m"]);
    expect(roots(resolvePreset(p, key("G", "mixolydian")))).toEqual(["G:maj", "C:maj", "D:maj"]);
  });

  test("minor-third keys fall back to qualities when the preset has no minorQualities", () => {
    const p = base({ qualities: ["maj", "maj", "maj"] });
    expect(roots(resolvePreset(p, key("A", "aeolian")))).toEqual(["A:maj", "D:maj", "E:maj"]);
  });

  test("a root that needs more than a double accidental is respelled rather than failing", () => {
    const p = base({ degrees: [{ degree: 3 }], qualities: ["maj"] });
    const r = resolvePreset(p, key("B##", "ionian"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(pc(r.value[0]?.root ?? n("C"))).toBe(5);
  });
});

describe("transposeProgression with slash basses", () => {
  test("moves the bass with the root and keeps the quality", () => {
    const out = transposeProgression([c("C/E"), c("G7/B")], 2, key("D", "ionian"));
    expect(out.map((x) => [noteText(x.root), x.quality, x.bass === undefined ? null : noteText(x.bass)])).toEqual([
      ["D", "maj", "F#"],
      ["A", "7", "C#"],
    ]);
  });

  test("non-finite semitones keep pitch and slash bass, and return fresh objects", () => {
    const input = [c("C/E")];
    const out = transposeProgression(input, Number.NaN, key("C", "ionian"));
    expect(out[0]?.root && pc(out[0].root)).toBe(0);
    expect(out[0]?.bass && pc(out[0].bass)).toBe(4);
    expect(out[0]).not.toBe(input[0]);
  });
});

describe("capoChart edge inputs", () => {
  const chords = [c("G"), c("D"), c("Em"), c("C")];

  test("non-finite maxFret means 7, giving rows for capo 0 to 7", () => {
    for (const m of [Number.NaN, Infinity, -Infinity]) {
      expect(capoChart(chords, m).map((r) => r.capo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    }
  });

  test("maxFret truncates and clamps to 0..7", () => {
    expect(capoChart(chords, 3.9).map((r) => r.capo)).toEqual([0, 1, 2, 3]);
    expect(capoChart(chords, -4).map((r) => r.capo)).toEqual([0]);
    expect(capoChart(chords, 12).map((r) => r.capo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  test("a slash bass moves down with the capo, is ignored for the open count, and is named by guitar names", () => {
    const row = capoChart([c("G/B")], 5)[5];
    expect(row?.capo).toBe(5);
    const shape = row?.shapes[0];
    expect(shape && noteText(shape.root)).toBe("D");
    expect(shape?.bass && noteText(shape.bass)).toBe("F#");
    expect(row?.openCount).toBe(1);
    expect(row?.allOpen).toBe(true);
  });

  test("an empty chord list gives rows with no shapes, all open", () => {
    const rows = capoChart([], 2);
    expect(rows).toHaveLength(3);
    for (const r of rows) {
      expect(r.shapes).toEqual([]);
      expect(r.openCount).toBe(0);
      expect(r.allOpen).toBe(true);
    }
  });

  test("shapes use guitar names for black keys (C# Eb F# Ab Bb)", () => {
    const row = capoChart([c("E"), c("F#")], 0)[0];
    expect(row?.shapes.map((s) => noteText(s.root))).toEqual(["E", "F#"]);
    const names = capoChart([c("A")], 0)[0]?.shapes.map((s) => noteText(s.root));
    expect(names).toEqual(["A"]);
    const q: ChordQualityId = "maj";
    const flat = capoChart([{ root: n("D#"), quality: q }], 0)[0]?.shapes[0];
    expect(flat && noteText(flat.root)).toBe("Eb");
  });
});
