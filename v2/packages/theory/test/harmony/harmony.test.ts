import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import type {
  ChordQualityId,
  ChordSymbol,
  Key,
  NoteName,
  PitchClass,
  ProgressionPreset,
  ScaleForChordCandidate,
} from "@gt/contracts";
import { parseNote, pc } from "../../src/notes/index.js";
import { scalePcs } from "../../src/scales/index.js";
import { CHORDS, chordPcs, harmonise, parseChord } from "../../src/chords/index.js";
import {
  OPEN_SHAPES,
  PROGRESSION_PRESETS,
  capoChart,
  detectKey,
  resolvePreset,
  scalesForChord,
  transposeProgression,
} from "../../src/harmony/index.js";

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

const noteText = (x: NoteName): string =>
  x.letter + (x.accidental < 0 ? "b".repeat(-x.accidental) : "#".repeat(x.accidental));

const chordText = (s: ChordSymbol): string =>
  noteText(s.root) + CHORDS[s.quality].symbol + (s.bass === undefined ? "" : `/${noteText(s.bass)}`);

const key = (tonic: string, mode: Key["mode"]): Key => ({ tonic: n(tonic), mode });

const preset = (id: string): ProgressionPreset => {
  const p = PROGRESSION_PRESETS.find((x) => x.id === id);
  if (p === undefined) throw new Error(`no preset ${id}`);
  return p;
};

const resolved = (id: string, k: Key): string[] => {
  const r = resolvePreset(preset(id), k);
  if (!r.ok) throw new Error(`preset ${id} failed: ${r.reason}`);
  return r.value.map(chordText);
};

/** Pitch classes a scale-for-chord candidate covers. */
const candidatePcs = (cand: ScaleForChordCandidate): PitchClass[] =>
  cand.source.kind === "arpeggio"
    ? chordPcs({ root: cand.root, quality: cand.source.quality })
    : scalePcs(pc(cand.root), cand.source.scale);

const modeAt = (cands: ScaleForChordCandidate[], i: number): string | undefined => {
  const cand = cands[i];
  return cand?.source.kind === "mode" ? `${noteText(cand.root)} ${cand.source.scale}` : undefined;
};

const isOpen = (s: ChordSymbol): boolean =>
  OPEN_SHAPES.some((o) => pc(o.root) === pc(s.root) && o.quality === s.quality);

/** One spelling per pitch class (as a guitarist would name the tonic). */
const TONICS = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
/** Both spellings of every pitch class that has two. */
const ALL_TONIC_SPELLINGS = ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"];

const QUALITY_IDS = Object.keys(CHORDS) as ChordQualityId[];

describe("detectKey", () => {
  test("TH-HA-1 detectKey([G, D, Em, C]) ranks G major first", () => {
    const r = detectKey({ kind: "chords", chords: ["G", "D", "Em", "C"].map(c) });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value).toHaveLength(3);
    const top = r.value[0];
    expect(top && noteText(top.key.tonic)).toBe("G");
    expect(top?.key.mode).toBe("ionian");
    const scores = r.value.map((x) => x.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });

  test("property: diatonic triads of any major key rank that key or its relative minor first", () => {
    const arb = fc
      .integer({ min: 0, max: 11 })
      .chain((t) => {
        const tonic = TONICS[t] ?? "C";
        const triads = harmonise(n(tonic), "ionian", "triad").map((h) => {
          if (h.chord === null) throw new Error("unnamed triad");
          return h.chord;
        });
        return fc.shuffledSubarray(triads, { minLength: 7, maxLength: 7 }).map((p) => [t, p] as const);
      });
    fc.assert(
      fc.property(arb, ([t, chords]) => {
        const r = detectKey({ kind: "chords", chords });
        if (!r.ok) return false;
        const top = r.value[0];
        if (top === undefined) return false;
        const topPc = pc(top.key.tonic);
        return (
          (top.key.mode === "ionian" && topPc === t) ||
          (top.key.mode === "aeolian" && topPc === (t + 9) % 12)
        );
      }),
      fcParams,
    );
  });
});

describe("scalesForChord", () => {
  test("TH-HA-2 in C major Fmaj7 gives F Lydian, Em7 gives E Phrygian, Am7 gives A Aeolian", () => {
    const k = key("C", "ionian");
    expect(modeAt(scalesForChord(c("Fmaj7"), k), 0)).toBe("F lydian");
    expect(modeAt(scalesForChord(c("Em7"), k), 0)).toBe("E phrygian");
    expect(modeAt(scalesForChord(c("Am7"), k), 0)).toBe("A aeolian");
    for (const sym of ["Fmaj7", "Em7", "Am7"]) {
      const top = scalesForChord(c(sym), k)[0];
      expect(top?.containsChordTones).toBe(true);
      expect(top && noteText(top.parentKey.tonic)).toBe("C");
      expect(top?.parentKey.mode).toBe("ionian");
    }
  });

  test("TH-HA-3 G7 in C major ranks G Mixolydian first and no mode lacking B or F above one that has both", () => {
    const cands = scalesForChord(c("G7"), key("C", "ionian"));
    expect(modeAt(cands, 0)).toBe("G mixolydian");
    const hasTritone = (cand: ScaleForChordCandidate): boolean => {
      const pcs = candidatePcs(cand);
      return pcs.includes(11) && pcs.includes(5);
    };
    const firstLacking = cands.findIndex((x) => x.source.kind === "mode" && !hasTritone(x));
    if (firstLacking >= 0) {
      cands.slice(firstLacking).forEach((x) => {
        if (x.source.kind === "mode") expect(hasTritone(x)).toBe(false);
      });
    }
    const scores = cands.map((x) => x.score);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });
});

describe("resolvePreset", () => {
  test("TH-HA-4 I V vi IV resolved in E gives E B C#m A", () => {
    expect(resolved("four-chord-pop", key("E", "ionian"))).toEqual(["E", "B", "C#m", "A"]);
  });

  test("TH-HA-5 Andalusian (i bVII bVI V) in A minor gives Am G F E", () => {
    expect(resolved("andalusian", key("A", "aeolian"))).toEqual(["Am", "G", "F", "E"]);
  });

  test("TH-HA-7 12-bar blues in a minor key uses i7 iv7 v7, not major I IV V", () => {
    const chords = resolved("twelve-bar-blues", key("A", "aeolian"));
    expect(chords).toContain("Am7");
    expect(chords).toContain("Dm7");
    expect(chords).toContain("Em7");
    for (const text of chords) expect(["Am7", "Dm7", "Em7"]).toContain(text);
    const major = resolved("twelve-bar-blues", key("A", "ionian"));
    expect(new Set(major)).toEqual(new Set(["A7", "D7", "E7"]));
  });

  test("property: every preset resolves in all 24 keys, under every tonic spelling", () => {
    expect(PROGRESSION_PRESETS.length).toBeGreaterThanOrEqual(12);
    for (const p of PROGRESSION_PRESETS) {
      for (const tonic of ALL_TONIC_SPELLINGS) {
        for (const mode of ["ionian", "aeolian"] as const) {
          const r = resolvePreset(p, key(tonic, mode));
          expect(r.ok, `${p.id} in ${tonic} ${mode}`).toBe(true);
          if (r.ok) expect(r.value).toHaveLength(p.degrees.length);
        }
      }
    }
  });
});

describe("transposeProgression", () => {
  const noteArb = fc.record({
    letter: fc.constantFrom("A", "B", "C", "D", "E", "F", "G" as const),
    accidental: fc.constantFrom(-1, 0, 1 as const),
  }) as fc.Arbitrary<NoteName>;
  const chordArb: fc.Arbitrary<ChordSymbol> = fc
    .tuple(noteArb, fc.constantFrom(...QUALITY_IDS), fc.option(noteArb, { nil: undefined }))
    .map(([root, quality, bass]) => (bass === undefined ? { root, quality } : { root, quality, bass }));
  const keyArb: fc.Arbitrary<Key> = fc
    .tuple(fc.constantFrom(...TONICS), fc.constantFrom("ionian", "aeolian" as const))
    .map(([t, mode]) => key(t, mode));

  test("property: transposing by n then -n returns the original pitch classes and qualities", () => {
    const shape = (s: ChordSymbol) => ({
      root: pc(s.root),
      quality: s.quality,
      bass: s.bass === undefined ? undefined : pc(s.bass),
    });
    fc.assert(
      fc.property(
        fc.array(chordArb, { maxLength: 8 }),
        fc.integer({ min: -24, max: 24 }),
        keyArb,
        keyArb,
        (prog, semis, there, back) => {
          const out = transposeProgression(transposeProgression(prog, semis, there), -semis, back);
          expect(out.map(shape)).toEqual(prog.map(shape));
        },
      ),
      fcParams,
    );
  });
});

describe("capoChart", () => {
  test("TH-HA-6 capoChart([G, D, Em, C]) gives D A Bm G at capo 5 and C G Am F at capo 7, with open counts", () => {
    const rows = capoChart(["G", "D", "Em", "C"].map(c));
    expect(rows.map((r) => r.capo)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const at = (capo: number) => rows.find((r) => r.capo === capo);
    expect(at(5)?.shapes.map(chordText)).toEqual(["D", "A", "Bm", "G"]);
    expect(at(5)?.openCount).toBe(3);
    expect(at(5)?.allOpen).toBe(false);
    expect(at(7)?.shapes.map(chordText)).toEqual(["C", "G", "Am", "F"]);
    expect(at(7)?.openCount).toBe(3);
    expect(at(7)?.allOpen).toBe(false);
    expect(at(0)?.shapes.map(chordText)).toEqual(["G", "D", "Em", "C"]);
    expect(at(0)?.openCount).toBe(4);
    expect(at(0)?.allOpen).toBe(true);
    for (const row of rows) {
      expect(row.openCount).toBe(row.shapes.filter(isOpen).length);
      expect(row.allOpen).toBe(row.openCount === row.shapes.length);
    }
  });
});

describe("WP-13 hardening sweep", () => {
  const cMajor: Key = { tonic: n("C"), mode: "ionian" };

  test("detectKey clamps huge weights so scores stay finite", () => {
    const r = detectKey({ kind: "pitch-classes", pitchClasses: [0, 4, 7], weights: [1e308, 1e308, 1e308] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const cand of r.value) expect(Number.isFinite(cand.score)).toBe(true);
    expect(r.value[0]?.key.tonic).toEqual(n("C"));
  });

  test("detectKey skips chords with prototype-key qualities", () => {
    const bad = { root: n("C"), quality: "toString" } as unknown as ChordSymbol;
    expect(detectKey({ kind: "chords", chords: [bad] })).toMatchObject({ ok: false, reason: "no-candidates" });
    const r = detectKey({ kind: "chords", chords: [bad, c("C"), c("G"), c("C")] });
    expect(r.ok).toBe(true);
  });

  test("transposeProgression: non-finite is a no-op shift, fractions round half away from zero", () => {
    const prog = [c("C"), c("G")];
    for (const s of [Number.NaN, Infinity, -Infinity]) {
      expect(transposeProgression(prog, s, cMajor).map((x) => pc(x.root))).toEqual([0, 7]);
    }
    expect(transposeProgression([c("C")], 6.5, cMajor).map((x) => pc(x.root))).toEqual([7]);
    expect(transposeProgression([c("C")], -6.5, cMajor).map((x) => pc(x.root))).toEqual([5]);
  });

  test("scalesForChord never throws on unknown quality or key mode", () => {
    for (const bad of ["toString", "__proto__", "constructor", "bogus"]) {
      const sym = { root: n("C"), quality: bad } as unknown as ChordSymbol;
      expect(scalesForChord(sym, cMajor)).toEqual([]);
      const key = { tonic: n("C"), mode: bad } as unknown as Key;
      expect(scalesForChord(c("C"), key)).toEqual([]);
      expect(() => transposeProgression([c("C")], 2, key)).not.toThrow();
    }
  });

  test("scalesForChord candidates own their source and parentKey objects", () => {
    const first = scalesForChord(c("C"), cMajor);
    const snapshot = JSON.stringify(first);
    for (const cand of first) {
      (cand.source as { kind: string }).kind = "mutated";
      cand.parentKey.tonic.letter = "A";
    }
    expect(JSON.stringify(scalesForChord(c("C"), cMajor))).toBe(snapshot);
    const parentKeys = new Set(first.map((x) => x.parentKey));
    expect(parentKeys.size).toBe(first.length);
  });
});

describe("resolvePreset unknown mode", () => {
  test.each(["toString", "__proto__", "constructor", "nope"])("mode %s fails instead of throwing", (mode) => {
    const key = { tonic: n("C"), mode } as unknown as Key;
    for (const p of PROGRESSION_PRESETS) {
      expect(resolvePreset(p, key)).toMatchObject({ ok: false, reason: "non-diatonic-degree" });
    }
  });
});
