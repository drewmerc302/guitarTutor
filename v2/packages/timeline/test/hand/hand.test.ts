import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import type { HandPosition, Timeline } from "@gt/contracts";
import { fcParams } from "@gt/testkit";
import { handPositions, inferFingers } from "../../src/hand/index.js";
import { STEP, eventById, line, n } from "./helpers.js";
import type { NoteSpec } from "./helpers.js";

/** A minor pentatonic box 1 at fret 5, ascending from string 6 to string 1. */
const BOX1_A = [
  n(6, 5), n(6, 8), n(5, 5), n(5, 7), n(4, 5), n(4, 7),
  n(3, 5), n(3, 7), n(2, 5), n(2, 8), n(1, 5), n(1, 8),
];

/** A minor pentatonic box 2 (frets 7 to 10), ascending from string 6 to string 1. */
const BOX2_A = [
  n(6, 8), n(6, 10), n(5, 7), n(5, 10), n(4, 7), n(4, 10),
  n(3, 7), n(3, 9), n(2, 8), n(2, 10), n(1, 8), n(1, 10),
];

function withFingers(tl: Timeline): Timeline {
  return inferFingers(tl, handPositions(tl));
}

describe("hand: positions and fingering", () => {
  test("HP-1 a lick entirely inside frets 7 to 10 yields one position anchored at 7", () => {
    const tl = line([n(3, 7), n(3, 9), n(2, 8), n(2, 10), n(1, 7), n(1, 10), n(2, 10), n(3, 9), n(4, 7)]);
    expect(handPositions(tl)).toEqual<HandPosition[]>([{ startTick: 0, endTick: tl.endTick, anchorFret: 7, span: 4 }]);
  });

  test("HP-2 box 1 then box 2 of A minor pentatonic yields two positions with the change at the first note that needs it", () => {
    const tl = line([...BOX1_A, ...BOX2_A]);
    // Box 2 starts with string 6 fret 8, still inside box 1's frets 5 to 8; string 6 fret 10
    // (step 13) is the first note box 1's hand cannot take.
    const change = 13 * STEP;
    expect(handPositions(tl)).toEqual<HandPosition[]>([
      { startTick: 0, endTick: change, anchorFret: 5, span: 4 },
      { startTick: change, endTick: tl.endTick, anchorFret: 7, span: 4 },
    ]);
  });

  test("HP-3 open strings between fretted notes at fret 7 do not create a position at the nut", () => {
    const tl = line([n(1, 0), n(3, 7), n(1, 0), n(3, 7), [n(1, 0), n(2, 0)], n(4, 7), n(6, 0), n(3, 7), n(2, 0)]);
    const hands = handPositions(tl);
    expect(hands).toEqual<HandPosition[]>([{ startTick: 0, endTick: tl.endTick, anchorFret: 7, span: 4 }]);
    // Open strings take no fretting finger (Finger 0).
    const fingered = inferFingers(tl, hands);
    for (const e of fingered.events.filter((x) => x.fret === 0)) {
      expect(e.finger, e.id).toBe(0);
      expect(e.fingerSource, e.id).toBe("inferred");
    }
  });

  test("HP-4 inferred fingers for box 1 at fret 5: fret 5 index, fret 7 ring, fret 8 pinky", () => {
    const tl = line(BOX1_A);
    const hands = handPositions(tl);
    expect(hands.map((h) => h.anchorFret)).toEqual([5]);
    const out = inferFingers(tl, hands);
    const want: Record<number, number> = { 5: 1, 7: 3, 8: 4 };
    for (const e of out.events) {
      expect(e.finger, e.id).toBe(want[e.fret]);
      expect(e.fingerSource, e.id).toBe("inferred");
      expect(e.fingerConfidence, e.id).toBeGreaterThan(0);
      expect(e.fingerConfidence, e.id).toBeLessThanOrEqual(1);
    }
    expect(out.hands).toEqual(hands);
  });

  test("HP-5 a bent note at anchor+2 is assigned the ring finger", () => {
    // Anchor 5 (box 1). String 3 fret 7 is bent at anchor + 2; string 2 fret 8 is bent at
    // anchor + 3, where the ring-finger override also applies (02 section 5.3), while the
    // unbent string 1 fret 8 keeps the pinky.
    const tl = line([n(4, 5), n(3, 7, { bend: true }), n(2, 5), n(2, 8, { bend: true }), n(1, 5), n(1, 8)]);
    const hands = handPositions(tl);
    expect(hands.map((h) => h.anchorFret)).toEqual([5]);
    const out = inferFingers(tl, hands);
    expect(eventById(out, `${1 * STEP}/3`).finger).toBe(3);
    expect(eventById(out, `${3 * STEP}/2`).finger).toBe(3);
    expect(eventById(out, `${5 * STEP}/1`).finger).toBe(4);
  });

  test("HP-5b a bent note in a barre takes the formula finger, not the bend override", () => {
    // Anchor 5. Fret 8 is anchor + 3: bent alone it would take the ring finger (HP-5), but here
    // it is barred with a plain fret-8 note on the adjacent string in the next group, so both
    // take the formula finger (pinky) with the in-position confidence.
    const tl = line([n(4, 5), n(3, 8, { bend: true }), n(2, 8), n(1, 5)]);
    const hands = handPositions(tl);
    expect(hands.map((h) => h.anchorFret)).toEqual([5]);
    const out = inferFingers(tl, hands);
    for (const id of [`${1 * STEP}/3`, `${2 * STEP}/2`]) {
      expect(eventById(out, id).finger, id).toBe(4);
      expect(eventById(out, id).fingerConfidence, id).toBe(0.9);
    }
  });

  test("among plans with equal changes and stretches the smaller anchor travel wins over later changes", () => {
    // A descending line 20 17 14 10 6 needs two changes in every plan, each with one stretched
    // note. Cutting before frets 14 and 10 (steps 2 and 3) travels 10 frets in total; cutting
    // before 14 and 6 (steps 2 and 4), the plan with the latest changes, travels 11.
    const tl = line([n(1, 20), n(1, 17), n(1, 14), n(1, 10), n(1, 6)]);
    const hands = handPositions(tl);
    expect(hands.map((h) => h.startTick)).toEqual([0, 2 * STEP, 3 * STEP]);
  });

  test("HP-6 a file-supplied fingering is never overwritten", () => {
    // Fret 7 at anchor 5 would infer the ring finger; the file says middle.
    const tl = line([n(4, 5), n(4, 7, { finger: 2 }), n(3, 5, { finger: 1 }), n(3, 7, { bend: true, finger: 4 }), n(2, 8)]);
    const out = withFingers(tl);
    const fileIds = [`${1 * STEP}/4`, `${2 * STEP}/3`, `${3 * STEP}/3`];
    for (const id of fileIds) {
      expect(eventById(out, id), id).toBe(eventById(tl, id));
    }
    expect(eventById(out, `${1 * STEP}/4`).finger).toBe(2);
    expect(eventById(out, `${1 * STEP}/4`).fingerSource).toBe("file");
    expect(eventById(out, `${1 * STEP}/4`).fingerConfidence).toBeUndefined();
    expect(eventById(out, `${3 * STEP}/3`).finger).toBe(4);
    expect(eventById(out, `${4 * STEP}/2`).fingerSource).toBe("inferred");
    // Running it again over its own output changes nothing.
    expect(inferFingers(out, out.hands)).toEqual(out);
  });

  /**
   * Brute force, independent of the implementation: try every way of cutting the line into
   * consecutive spans and keep the fewest spans whose fretted notes one hand position covers.
   * A position reaches anchor - 1 to anchor + 4, but one position uses at most one of the two
   * reaches (02 section 5.3: a four-fret hand, index back one fret or pinky forward one), so a
   * span is coverable exactly when its fretted notes lie within five consecutive frets. Open
   * strings never constrain.
   */
  function minPositionsBrute(steps: readonly NoteSpec[][]): number {
    const frets = steps.map((g) => g.filter((x) => x.f > 0).map((x) => x.f));
    if (frets.every((f) => f.length === 0)) return 0;
    const count = steps.length;
    let best = Number.POSITIVE_INFINITY;
    for (let mask = 0; mask < 1 << (count - 1); mask++) {
      let spans = 0;
      let lo = Number.POSITIVE_INFINITY;
      let hi = Number.NEGATIVE_INFINITY;
      let ok = true;
      for (let i = 0; i < count && ok; i++) {
        if (i === 0 || ((mask >> (i - 1)) & 1) === 1) {
          spans++;
          lo = Number.POSITIVE_INFINITY;
          hi = Number.NEGATIVE_INFINITY;
        }
        for (const f of frets[i] ?? []) {
          lo = Math.min(lo, f);
          hi = Math.max(hi, f);
        }
        ok = hi - lo <= 4 || hi < lo;
      }
      if (ok) best = Math.min(best, spans);
    }
    return best;
  }

  const groupArb = fc
    .record({
      base: fc.integer({ min: 1, max: 20 }),
      notes: fc.uniqueArray(
        fc.record({ s: fc.integer({ min: 1, max: 6 }), off: fc.integer({ min: 0, max: 4 }), kind: fc.integer({ min: 0, max: 4 }) }),
        { minLength: 1, maxLength: 3, selector: (x) => x.s },
      ),
    })
    .map(({ base, notes }) => notes.map((x) => n(x.s, x.kind === 0 ? 0 : base + x.off)));

  test("HP-7 position count is minimal against brute force on short random lines (property)", () => {
    fc.assert(
      fc.property(fc.array(groupArb, { minLength: 1, maxLength: 8 }), (steps) => {
        const tl = line(steps);
        const hands = handPositions(tl);
        expect(hands.length).toBe(minPositionsBrute(steps));
        // Contiguous, ending at the timeline's end.
        hands.forEach((h, i) => {
          expect(h.span).toBe(4);
          expect(h.startTick).toBeLessThan(h.endTick);
          if (i + 1 < hands.length) expect(h.endTick).toBe(hands[i + 1]?.startTick);
        });
        if (hands.length > 0) expect(hands[hands.length - 1]?.endTick).toBe(tl.endTick);
        // Each position covers its fretted notes, using at most one of the two reaches.
        for (const h of hands) {
          const inside = tl.events.filter((e) => e.fret > 0 && e.tick >= h.startTick && e.tick < h.endTick).map((e) => e.fret);
          const a = h.anchorFret;
          const back = inside.every((f) => f >= a - 1 && f <= a + 3);
          const fwd = inside.every((f) => f >= a && f <= a + 4);
          expect(back || fwd, `anchor ${a} frets ${inside.join(",")}`).toBe(true);
        }
        // Every fretted note lies inside some position.
        for (const e of tl.events.filter((x) => x.fret > 0)) {
          expect(hands.some((h) => e.tick >= h.startTick && e.tick < h.endTick), e.id).toBe(true);
        }
      }),
      fcParams,
    );
  });
});
