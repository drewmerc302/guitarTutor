import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import { parseChord } from "@gt/theory";
import type { ChordSymbol, Instrument, VoiceLeadingOptions, Voicing } from "@gt/contracts";
import { TUNINGS, makeInstrument } from "../../src/instrument/index.js";
import { authoredOpenShapes, cagedForms, voicings } from "../../src/voicings/index.js";
import { selectVoicings } from "../../src/voiceleading/index.js";
import { fromShape, toShape } from "../voicings/shape.js";

const EPS = 1e-9;

function build(): Instrument {
  const r = makeInstrument(TUNINGS.standard.tuning, 0, 24);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}

const STD = build();

function chord(text: string): ChordSymbol {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`parseChord failed: ${r.reason}`);
  return r.value;
}

/**
 * Candidates for the named-chord cases: the authored open shapes and the
 * CAGED forms, so open shapes compete against barres up the neck. (The
 * finder's generated partial shapes such as x320xx are left out: they
 * outrank the full open shapes in the WP-16 rank score.)
 */
function candidates(sym: ChordSymbol): Voicing[] {
  const out: Voicing[] = [];
  const seen = new Set<string>();
  for (const v of [...authoredOpenShapes(sym), ...cagedForms(STD, sym)]) {
    const key = toShape(v.frets);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  }
  return out;
}

/** Hand position as the tests read it: the lowest fretted (non-open) fret, 0 when nothing is fretted. */
function lowestFretted(v: Voicing): number {
  const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
  return fretted.length === 0 ? 0 : Math.min(...fretted);
}

/** A synthetic voicing: frets in contract order (string 1 first), with a difficulty. */
function synthetic(frets: (number | null)[], difficulty: number): Voicing {
  return {
    frets,
    fingers: frets.map(() => null),
    barres: [],
    baseFret: 1,
    toneRoles: frets.map(() => null),
    omitted: [],
    source: "generated",
    difficulty,
  };
}

const PROGRESSION = ["C", "G", "Am", "F"].map(chord);

describe("selectVoicings", () => {
  test("NK-VL-1 C, G, Am, F in open position selects the four open shapes", () => {
    const r = selectVoicings(PROGRESSION, PROGRESSION.map(candidates));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.voicings.map((v) => toShape(v.frets))).toEqual(["x32010", "320003", "x02210", "133211"]);
    expect(r.value.picks).toHaveLength(4);
    expect(r.value.moves[0]).toBe(0);
  });

  test("NK-VL-1 on the finder's own output every pick sits at or below fret 3 and C is x32010", () => {
    const cands = PROGRESSION.map((sym) => {
      const found = voicings(STD, sym);
      if (!found.ok) throw new Error(`voicings failed: ${found.reason}`);
      return found.value;
    });
    const r = selectVoicings(PROGRESSION, cands);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    for (const v of r.value.voicings) {
      const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
      expect(Math.max(0, ...fretted)).toBeLessThanOrEqual(3);
    }
    expect(toShape(r.value.voicings[0]?.frets ?? [])).toBe("x32010");
  });

  test("NK-VL-2 locking chord 2 to a barre at fret 10 pulls chords 1 and 3 up the neck", () => {
    const cands = PROGRESSION.map(candidates);
    const g = cands[1] ?? [];
    const barre = g.findIndex((v) => toShape(v.frets) === "x-10-12-12-12-10");
    expect(barre).toBeGreaterThanOrEqual(0);

    const free = selectVoicings(PROGRESSION, cands);
    const locked = selectVoicings(PROGRESSION, cands, { locks: [{ chord: 1, candidate: barre }] });
    expect(free.ok && locked.ok).toBe(true);
    if (!free.ok || !locked.ok) return;

    expect(locked.value.picks[1]).toBe(barre);
    for (const i of [0, 2]) {
      const before = lowestFretted(free.value.voicings[i] as Voicing);
      const after = lowestFretted(locked.value.voicings[i] as Voicing);
      expect(after).toBeGreaterThanOrEqual(7);
      expect(after).toBeGreaterThan(before);
    }
  });

  // Six candidates per chord, each a random six-string shape with a random difficulty.
  const shapeArb = fc.array(fc.option(fc.integer({ min: 0, max: 15 }), { nil: null }), {
    minLength: 6,
    maxLength: 6,
  });
  const layerArb = fc.array(
    fc.record({ frets: shapeArb, difficulty: fc.integer({ min: 0, max: 5_000_000 }) }),
    { minLength: 6, maxLength: 6 },
  );
  const progressionArb = fc.array(layerArb, { minLength: 4, maxLength: 4 });

  /** Every full path, costed by `selectVoicings` itself with every slot locked. */
  function bruteForce(
    chords: ChordSymbol[],
    cands: Voicing[][],
    loop: boolean,
  ): { picks: number[]; cost: number; moves: number[] }[] {
    const out: { picks: number[]; cost: number; moves: number[] }[] = [];
    const sizes = cands.map((c) => c.length);
    const picks = sizes.map(() => 0);
    for (;;) {
      const opts: VoiceLeadingOptions = { loop, locks: picks.map((candidate, chord) => ({ chord, candidate })) };
      const r = selectVoicings(chords, cands, opts);
      if (!r.ok) throw new Error(`locked path failed: ${r.reason}`);
      if (r.value.picks.join() !== picks.join()) throw new Error("a lock was not honoured");
      out.push({ picks: [...picks], cost: r.value.cost, moves: r.value.moves });
      let k = picks.length - 1;
      while (k >= 0 && (picks[k] as number) + 1 >= (sizes[k] as number)) {
        picks[k] = 0;
        k--;
      }
      if (k < 0) return out;
      picks[k] = (picks[k] as number) + 1;
    }
  }

  /** Independent reference cost, written from the spec formula; shares no code with src. */
  function handRef(v: Voicing): number | null {
    const fretted = v.frets.filter((f): f is number => f !== null && f > 0);
    return fretted.length === 0 ? null : Math.min(...fretted);
  }
  function moveRef(a: Voicing, b: Voicing): number {
    const ha = handRef(a);
    const hb = handRef(b);
    const dist = ha === null || hb === null ? 0 : Math.abs(ha - hb);
    const note = (f: number | null | undefined): number | null => (f !== null && f !== undefined && f > 0 ? f : null);
    let changed = 0;
    let same = 0;
    for (let i = 0; i < a.frets.length; i++) {
      const x = note(a.frets[i]);
      const y = note(b.frets[i]);
      if (x !== y) changed++;
      else if (x !== null) same++;
    }
    // Playing the same shape again costs nothing, and earns nothing either.
    return changed === 0 ? 0 : 1.0 * dist + 0.5 * changed - 0.25 * same;
  }
  function baseRef(layer: Voicing[]): number[] {
    return layer.map((_, i) => (layer.length === 1 ? 0 : (3.5 * i) / (layer.length - 1)));
  }
  /** Reference minimum over every path, and the reference cost of a given path. */
  function refCosts(cands: Voicing[][], loop: boolean): { min: number; of: (picks: number[]) => number } {
    const bases = cands.map(baseRef);
    const at = (i: number, p: number): Voicing => (cands[i] as Voicing[])[p] as Voicing;
    const of = (picks: number[]): number => {
      let total = 0;
      for (let i = 0; i < picks.length; i++) {
        total += (bases[i] as number[])[picks[i] as number] as number;
        if (i > 0) total += moveRef(at(i - 1, picks[i - 1] as number), at(i, picks[i] as number));
      }
      const last = picks.length - 1;
      if (loop) total += moveRef(at(last, picks[last] as number), at(0, picks[0] as number));
      return total;
    };
    let min = Infinity;
    const picks = cands.map(() => 0);
    for (;;) {
      min = Math.min(min, of(picks));
      let k = picks.length - 1;
      while (k >= 0 && (picks[k] as number) + 1 >= (cands[k] as Voicing[]).length) {
        picks[k] = 0;
        k--;
      }
      if (k < 0) return { min, of };
      picks[k] = (picks[k] as number) + 1;
    }
  }

  test("NK-VL-3 the result is optimal against brute force for 4 chords x 6 candidates (property)", () => {
    const chords = PROGRESSION;
    fc.assert(
      fc.property(progressionArb, fc.boolean(), (layers, loop) => {
        const cands = layers.map((l) => l.map((c) => synthetic(c.frets, c.difficulty)));
        const snapshot = JSON.stringify(cands);
        const r = selectVoicings(chords, cands, { loop });
        expect(JSON.stringify(cands)).toBe(snapshot);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const ref = refCosts(cands, loop);
        expect(Math.abs(r.value.cost - ref.min)).toBeLessThan(1e-9);
        // The picks achieve that minimum under the reference cost.
        expect(Math.abs(ref.of(r.value.picks) - ref.min)).toBeLessThan(1e-9);
        expect(r.value.voicings.map((v) => v.frets)).toEqual(r.value.picks.map((p, i) => cands[i]?.[p]?.frets));
        // Deterministic.
        expect(selectVoicings(chords, cands, { loop })).toEqual(r);
      }),
      fcParams,
    );
  }, 60_000);

  test("NK-VL-6 the order of the candidates counts, best first, and not their difficulty", () => {
    const layer = [30, Number.NaN, 0].map((d) => synthetic([1, null, null, null], d));
    const one = [chord("C")];
    const free = selectVoicings(one, [layer]);
    expect(free.ok && free.value.picks).toEqual([0]);
    const costs = [0, 1, 2].map((candidate) => {
      const pinned = selectVoicings(one, [layer], { locks: [{ chord: 0, candidate }] });
      return pinned.ok ? pinned.value.cost : NaN;
    });
    expect(costs).toEqual([0, 1.75, 3.5]);
  });

  test.each([
    ["G D Em C", "320003 xx0232 022000 x32010"],
    ["C G Am F", "x32010 320003 x02210 133211"],
    ["G C D G", "320003 x32010 xx0232 320003"],
    ["Em G D A", "022000 320003 xx0232 x02220"],
    ["C Am Dm G7", "x32010 x02210 xx0231 320001"],
    ["E A B7 E", "022100 x02220 x21202 022100"],
    ["G", "320003"],
    ["D", "xx0232"],
    ["Em", "022000"],
    ["A", "x02220"],
  ])("NK-VL-6 %s, played round and round, takes the shapes everyone learns first", (names, shapes) => {
    const chords = names.split(" ").map(chord);
    const cands = chords.map((sym) => {
      const found = voicings(STD, sym);
      if (!found.ok) throw new Error(found.reason);
      return found.value;
    });
    const r = selectVoicings(chords, cands, { loop: true });
    expect(r.ok && r.value.voicings.map((v) => toShape(v.frets)).join(" ")).toBe(shapes);
  });

  test("NK-VL-4 a chord with no candidates returns a typed failure naming the chord", () => {
    const cands = PROGRESSION.map(candidates);
    cands[2] = [];
    const r = selectVoicings(PROGRESSION, cands);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("no-candidates");
    expect(r.detail).toEqual({ chordIndex: 2, chord: chord("Am") });
  });

  test("NK-VL-4 an out-of-range lock returns invalid-lock naming the chord", () => {
    const cands = PROGRESSION.map(candidates);
    const r = selectVoicings(PROGRESSION, cands, { locks: [{ chord: 3, candidate: 99 }] });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("invalid-lock");
    expect(r.detail).toEqual({ chordIndex: 3, chord: chord("F") });
  });

  test("NK-VL-4 an override fills an empty slot and mismatched lengths fail", () => {
    const cands = PROGRESSION.map(candidates);
    cands[2] = [];
    const am = synthetic(fromShape("x02210"), 0);
    const r = selectVoicings(PROGRESSION, cands, { overrides: [{ chord: 2, voicing: am }] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.picks[2]).toBe(0);
      expect(r.value.voicings[2]?.frets).toEqual(am.frets);
    }
    const m = selectVoicings(PROGRESSION, cands.slice(0, 3));
    expect(m.ok).toBe(false);
    if (!m.ok) expect(m.reason).toBe("length-mismatch");
  });

  /**
   * NK-VL-5, made precise. The loop cost is the total over the cycle, so a
   * pure minimum cannot promise anything about which move closes it: when
   * the cheapest cycle's closing move is its largest and no other cycle is
   * as cheap, the minimum must still be taken. "When an alternative exists"
   * therefore means: when some other cycle of the same (minimum) total cost
   * closes with a move that is not strictly the largest, the selection never
   * returns a cycle whose closing move is strictly the largest.
   */
  const smallLayerArb = fc.array(
    fc.record({
      frets: fc.array(fc.option(fc.integer({ min: 0, max: 7 }), { nil: null }), { minLength: 4, maxLength: 4 }),
      difficulty: fc.constantFrom(0, 1, 2),
    }),
    { minLength: 1, maxLength: 4 },
  );

  function strictlyLargestClose(moves: number[]): boolean {
    const [close, ...rest] = moves;
    return rest.length > 0 && (close as number) > Math.max(...rest) + EPS;
  }

  test("NK-VL-5 with loop, the last-to-first move is never the largest in the cycle when an alternative exists", () => {
    fc.assert(
      fc.property(fc.array(smallLayerArb, { minLength: 3, maxLength: 4 }), (layers) => {
        const chords = layers.map(() => chord("C"));
        const cands = layers.map((l) => l.map((c) => synthetic(c.frets, c.difficulty)));
        const r = selectVoicings(chords, cands, { loop: true });
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const all = bruteForce(chords, cands, true);
        const best = Math.min(...all.map((p) => p.cost));
        expect(r.value.cost).toBeCloseTo(best, 9);
        const optimal = all.filter((p) => p.cost <= best + EPS);
        if (optimal.some((p) => !strictlyLargestClose(p.moves))) {
          expect(strictlyLargestClose(r.value.moves)).toBe(false);
        }
      }),
      fcParams,
    );
  }, 60_000);

  test("NK-VL-5 a looped progression of equal-cost cycles closes with a move that is not the largest", () => {
    // One note on string 1, chord 2 at fret 4, chord 3 at fret 6. Chord 1 at
    // fret 1, first in its list, gives hand moves 3, 2 and a closing 5 (the
    // largest). At fret 8 it gives 4, 2 and a closing 2, and its place in the
    // list costs the 2 it saves: the cycles tie. The others are far off. A
    // plain lowest-index tie-break would pick fret 1.
    const one = (f: number): Voicing => synthetic([f, null, null, null], 0);
    const chords = ["C", "G", "Am"].map(chord);
    const cands = [[1, 20, 20, 20, 8, 20, 20, 20].map(one), [one(4)], [one(6)]];
    const all = bruteForce(chords, cands, true);
    expect(all[0]?.cost).toBeCloseTo(all[4]?.cost ?? NaN, 9);
    expect(Math.min(...all.map((p) => p.cost))).toBeCloseTo(all[0]?.cost ?? NaN, 9);
    expect(strictlyLargestClose(all[0]?.moves ?? [])).toBe(true);

    const r = selectVoicings(chords, cands, { loop: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.picks).toEqual([4, 0, 0]);
    expect(strictlyLargestClose(r.value.moves)).toBe(false);
  });
});
