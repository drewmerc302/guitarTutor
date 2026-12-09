import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { Scale } from "tonal";
import { fcParams, oracleScalePcs } from "@gt/testkit";
import type { DegreeLabel, PitchClass, ScaleId } from "@gt/contracts";
import {
  SCALES,
  characteristicTones,
  degreeLabels,
  getScale,
  modesOf,
  parentOf,
  pentatonicsWithin,
  scalePcs,
} from "../../src/scales/index.js";

const IDS = Object.keys(SCALES) as ScaleId[];

/**
 * Our id mapped to Tonal's scale name. Every one of the 41 entries has a Tonal
 * scale, so none falls back to an interval-formula comparison. Two names need a
 * note: Tonal calls ionian "major" and aeolian "minor"; Tonal has no
 * "bebop dominant" but its "bebop" is the same eight-note set (0 2 4 5 7 9 10 11).
 */
const TONAL_NAME: Record<ScaleId, string> = {
  ionian: "major",
  dorian: "dorian",
  phrygian: "phrygian",
  lydian: "lydian",
  mixolydian: "mixolydian",
  aeolian: "minor",
  locrian: "locrian",
  "melodic-minor": "melodic minor",
  "dorian-b2": "dorian b2",
  "lydian-augmented": "lydian augmented",
  "lydian-dominant": "lydian dominant",
  "mixolydian-b6": "mixolydian b6",
  "locrian-natural-2": "locrian #2",
  altered: "altered",
  "harmonic-minor": "harmonic minor",
  "locrian-natural-6": "locrian 6",
  "ionian-augmented": "major augmented",
  "dorian-sharp-4": "dorian #4",
  "phrygian-dominant": "phrygian dominant",
  "lydian-sharp-2": "lydian #9",
  ultralocrian: "ultralocrian",
  "harmonic-major": "harmonic major",
  "dorian-b5": "dorian b5",
  "phrygian-b4": "phrygian b4",
  "lydian-b3": "lydian diminished",
  "mixolydian-b2": "mixolydian b2",
  "lydian-augmented-sharp-2": "lydian augmented #2",
  "locrian-bb7": "locrian bb7",
  "major-pentatonic": "major pentatonic",
  "minor-pentatonic": "minor pentatonic",
  "major-blues": "major blues",
  "minor-blues": "minor blues",
  "whole-tone": "whole tone",
  "diminished-half-whole": "half-whole diminished",
  "diminished-whole-half": "diminished",
  augmented: "augmented",
  "double-harmonic": "double harmonic major",
  "hungarian-minor": "hungarian minor",
  hirajoshi: "hirajoshi",
  "in-sen": "in-sen",
  "bebop-dominant": "bebop",
};

/** Entries compared against their interval formula because Tonal has no scale by that name. */
const NO_TONAL_SCALE: ScaleId[] = [];

const TONICS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

const sorted = (xs: readonly number[]): number[] => [...xs].sort((a, b) => a - b);

/** Tonal interval name ("3m", "4A", "7d") to our degree label ("b3", "#4", "bb7"). */
function tonalToLabel(name: string): string {
  const m = /^(\d+)([PMmAd]+)$/.exec(name);
  if (m === null) throw new Error(`unparseable tonal interval ${name}`);
  const num = Number(m[1]);
  const q = m[2] as string;
  const perfectClass = [1, 4, 5].includes(((num - 1) % 7) + 1);
  let acc = 0;
  if (q === "m") acc = -1;
  else if (q[0] === "A") acc = q.length;
  else if (q[0] === "d") acc = -(q.length + (perfectClass ? 0 : 1));
  const prefix = acc < 0 ? "b".repeat(-acc) : "#".repeat(acc);
  return `${prefix}${num}`;
}

describe("catalogue", () => {
  test("TH-SC-0 the catalogue has exactly 41 entries keyed by their own id", () => {
    expect(IDS).toHaveLength(41);
    for (const id of IDS) {
      expect(SCALES[id].id).toBe(id);
      expect(SCALES[id].intervals[0]).toBe(0);
    }
  });

  test("TH-SC-0 getScale returns an unknown-scale failure for a bad id", () => {
    const ok = getScale("dorian");
    expect(ok.ok).toBe(true);
    const bad = getScale("not-a-scale");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.reason).toBe("unknown-scale");
  });
});

describe("TH-SC-1 pitch-class sets equal Tonal's for all 12 tonics", () => {
  for (const id of IDS) {
    test(`TH-SC-1 ${id}`, () => {
      TONICS.forEach((name, i) => {
        const tonic = i as PitchClass;
        const ours = sorted(scalePcs(tonic, id));
        if (NO_TONAL_SCALE.includes(id)) {
          expect(ours).toEqual(sorted(SCALES[id].intervals.map((s) => (s + tonic) % 12)));
        } else {
          expect(ours, `${name} ${id}`).toEqual(oracleScalePcs(name, TONAL_NAME[id]));
        }
      });
    });
  }
});

describe("modes and parents", () => {
  test("TH-SC-2 dorian is mode 2 of major; parentOf('dorian') returns ionian, degree 2", () => {
    expect(parentOf("dorian")).toEqual({ scale: "ionian", degree: 2 });
    expect(modesOf("ionian")[1]?.id).toBe("dorian");
  });

  test("TH-SC-2 every parent has seven modes in degree order, each a rotation of its parent", () => {
    for (const parent of ["ionian", "melodic-minor", "harmonic-minor", "harmonic-major"] as const) {
      const modes = modesOf(parent);
      expect(modes).toHaveLength(7);
      const base = SCALES[parent].intervals;
      modes.forEach((mode, i) => {
        expect(parentOf(mode.id)).toEqual({ scale: parent, degree: i + 1 });
        const root = base[i] as number;
        const rotated = base.map((_, j) => (((base[(i + j) % 7] as number) - root) % 12 + 12) % 12);
        expect(mode.intervals).toEqual(rotated);
      });
    }
  });

  test("TH-SC-2 non-modes have no parent", () => {
    expect(parentOf("minor-blues")).toBeUndefined();
    expect(parentOf("hirajoshi")).toBeUndefined();
  });
});

describe("characteristic tones", () => {
  const labelOf = (id: ScaleId, semitone: number): DegreeLabel | undefined =>
    degreeLabels(id)[SCALES[id].intervals.indexOf(semitone)];

  test("TH-SC-3 lydian's characteristic tone is #4; dorian's is natural 6; phrygian's is b2", () => {
    expect(characteristicTones("lydian").map((s) => labelOf("lydian", s))).toEqual(["#4"]);
    expect(characteristicTones("dorian").map((s) => labelOf("dorian", s))).toEqual(["6"]);
    expect(characteristicTones("phrygian").map((s) => labelOf("phrygian", s))).toEqual(["b2"]);
  });

  test("TH-SC-3 every characteristic tone belongs to its scale", () => {
    for (const id of IDS) {
      for (const s of characteristicTones(id)) expect(SCALES[id].intervals).toContain(s);
    }
  });
});

describe("blues", () => {
  test("TH-SC-4 minor blues is [0,3,5,6,7,10]; major blues is [0,2,3,4,7,9]", () => {
    expect(SCALES["minor-blues"].intervals).toEqual([0, 3, 5, 6, 7, 10]);
    expect(SCALES["major-blues"].intervals).toEqual([0, 2, 3, 4, 7, 9]);
  });
});

describe("pentatonicsWithin", () => {
  test("TH-SC-5 pentatonicsWithin('ionian') includes the major pentatonic on 1 and on 5", () => {
    const found = pentatonicsWithin("ionian");
    expect(found).toContainEqual({ scale: "major-pentatonic", degree: 1, offset: 0 });
    expect(found).toContainEqual({ scale: "major-pentatonic", degree: 5, offset: 7 });
  });

  test("TH-SC-5 ionian also holds the minor pentatonic on 2, 3 and 6", () => {
    const minors = pentatonicsWithin("ionian")
      .filter((p) => p.scale === "minor-pentatonic")
      .map((p) => p.degree);
    expect(minors).toEqual([2, 3, 6]);
  });

  test("TH-SC-5 every result is a subset of the scale", () => {
    for (const id of IDS) {
      const pcs = new Set(scalePcs(0, id));
      for (const p of pentatonicsWithin(id)) {
        for (const s of SCALES[p.scale].intervals) expect(pcs.has(((s + p.offset) % 12) as PitchClass)).toBe(true);
      }
    }
  });
});

describe("uniqueness", () => {
  test("TH-SC-6 no two catalogue ids share an interval set unless listed as aliases", () => {
    const seen = new Map<string, ScaleId>();
    for (const id of IDS) {
      const key = SCALES[id].intervals.join(",");
      const prior = seen.get(key);
      if (prior !== undefined) {
        const a = SCALES[id];
        const b = SCALES[prior];
        const listed = a.aliases.includes(prior) || b.aliases.includes(id);
        expect(listed, `${id} duplicates ${prior}`).toBe(true);
      }
      seen.set(key, id);
    }
  });
});

describe("interval oracle", () => {
  for (const id of IDS) {
    test(`interval oracle ${id}: degree labels agree with Tonal's interval names`, () => {
      const tonal = Scale.get(`C ${TONAL_NAME[id]}`).intervals;
      expect(tonal).toHaveLength(SCALES[id].intervals.length);
      expect(degreeLabels(id)).toEqual(tonal.map(tonalToLabel));
    });
  }
});

describe("property", () => {
  test("scalePcs has as many distinct pitch classes as intervals and contains the tonic", () => {
    fc.assert(
      fc.property(fc.constantFrom(...IDS), fc.integer({ min: 0, max: 11 }), (id, t) => {
        const tonic = t as PitchClass;
        const pcs = scalePcs(tonic, id);
        expect(new Set(pcs).size).toBe(SCALES[id].intervals.length);
        expect(pcs[0]).toBe(tonic);
        expect(pcs).toContain(tonic);
      }),
      fcParams,
    );
  });
});

describe("catalogue immutability", () => {
  test("mutating shared scale data throws and leaves later calls unchanged", () => {
    const before = scalePcs(0, "ionian");
    const def = getScale("ionian");
    if (!def.ok) throw new Error("ionian missing");
    expect(() => def.value.intervals.push(99)).toThrow();
    expect(() => (def.value.intervals as number[]).sort()).toThrow();
    expect(() => def.value.fitsChords?.pop()).toThrow();
    expect(() => def.value.aliases.push("x")).toThrow();
    expect(() => ((def.value as { name: string }).name = "x")).toThrow();
    expect(() => ((SCALES as Record<string, unknown>).ionian = null)).toThrow();
    for (const m of modesOf("ionian")) expect(() => m.intervals.push(1)).toThrow();
    expect(scalePcs(0, "ionian")).toEqual(before);
    expect(getScale("ionian").ok).toBe(true);
  });
});
