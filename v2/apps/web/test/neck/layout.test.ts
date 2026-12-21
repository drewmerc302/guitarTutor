import type { NeckVM, Orientation } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import {
  MIN_ACTIVE_RADIUS,
  MIN_CONTEXT_RADIUS,
  amountPlace,
  durationRadius,
  labelPx,
  markerRadii,
  neckBox,
  neckSize,
  stringPoints,
  stringSpacing,
  stringWeight,
} from "../../src/neck/layout";
import { bareNeck } from "./support/frames";

/** Fret spaces in pixels, in fret order. */
function fretSpaces(neck: NeckVM, length: number): number[] {
  const box = neckBox(neck, neckSize(neck, length));
  const at = neck.fretWires.map((w) => (neck.orientation === "horizontal" ? w.line.from.x * box.w : w.line.from.y * box.h)).sort((a, b) => a - b);
  return at.slice(1).map((x, i) => x - (at[i] as number));
}

describe("neckSize", () => {
  it("fills the length it is given in the harness, for 4 to 8 strings, both ways up", () => {
    for (const strings of [4, 5, 6, 7, 8]) {
      const across = neckSize(bareNeck(strings, 5, 12), 1180);
      expect(across.width).toBe(1180);
      const down = neckSize(bareNeck(strings, 5, 12, "vertical"), 1180);
      expect(down.height).toBe(1180);
      // Every string gets the same room, whatever their number.
      const spacing = stringSpacing(bareNeck(strings, 5, 12), neckBox(bareNeck(strings, 5, 12), across));
      expect(spacing).toBeCloseTo(stringSpacing(bareNeck(6, 5, 12), neckBox(bareNeck(6, 5, 12), neckSize(bareNeck(6, 5, 12), 1180))), 5);
    }
  });

  it("grows the drawing instead of shrinking the markers when the whole neck is shown", () => {
    const whole = bareNeck(6, 0, 24);
    const size = neckSize(whole, 1180);
    expect(size.width).toBeGreaterThan(1180);
    expect(Math.min(...fretSpaces(whole, 1180))).toBeGreaterThan(2 * MIN_CONTEXT_RADIUS);
    const radii = markerRadii(whole, neckBox(whole, size));
    expect(radii.context).toBeGreaterThanOrEqual(MIN_CONTEXT_RADIUS);
    expect(radii.active).toBeGreaterThanOrEqual(MIN_ACTIVE_RADIUS);
  });
});

describe("markerRadii", () => {
  it("is at least 36 px across sounding and 28 px in the context, sounding clearly larger", () => {
    expect(MIN_ACTIVE_RADIUS * 2).toBe(36);
    expect(MIN_CONTEXT_RADIUS * 2).toBe(28);
    for (const length of [320, 640, 1180]) {
      const neck = bareNeck(6, 5, 12);
      const r = markerRadii(neck, neckBox(neck, neckSize(neck, length)));
      expect(r.context).toBeGreaterThanOrEqual(MIN_CONTEXT_RADIUS);
      expect(r.active).toBeGreaterThanOrEqual(MIN_ACTIVE_RADIUS);
      expect(r.active / r.context).toBeGreaterThan(1.25);
    }
  });

  it("leaves a gap between the discs of neighbouring strings", () => {
    const neck = bareNeck(6, 5, 12);
    const box = neckBox(neck, neckSize(neck, 1180));
    const r = markerRadii(neck, box);
    expect(stringSpacing(neck, box) - 2 * r.context).toBeGreaterThan(20);
    expect(stringSpacing(neck, box)).toBeGreaterThan(r.active + r.context);
  });
});

describe("neckBox", () => {
  it("leaves room for an open-string marker outside the first fret when the nut is out of view", () => {
    for (const handedness of ["right", "left"] as const) {
      const neck = bareNeck(6, 5, 12, "horizontal", handedness);
      const size = neckSize(neck, 1180);
      const box = neckBox(neck, size);
      // The view-model centres that marker 0.025 of the neck outside the first wire.
      const margin = handedness === "right" ? box.x : size.width - box.x - box.w;
      expect(margin - 0.025 * box.w).toBeGreaterThanOrEqual(markerRadii(neck, box).active);
    }
  });
});

describe("strings", () => {
  it("weigh 1.2 px to 2.9 px, whatever their number", () => {
    for (const n of [4, 6, 8]) {
      const weights = Array.from({ length: n }, (_, i) => stringWeight(i + 1, n));
      expect(weights[0]).toBeCloseTo(1.2, 5);
      expect(weights[n - 1]).toBeCloseTo(2.9, 5);
      expect([...weights].sort((a, b) => a - b)).toEqual(weights);
    }
  });

  it("go through the bent point and run from edge to edge of the drawing", () => {
    const up = bareNeck(6, 5, 12);
    const size = neckSize(up, 1180);
    const box = neckBox(up, size);
    const line = (up.stringLines[2] as NeckVM["stringLines"][number]).line;
    const bent = stringPoints(up, line, { x: 0.5, y: 0.6 }, box, size);
    expect(bent).toHaveLength(3);
    expect(bent[0]?.x).toBe(0);
    expect(bent[2]?.x).toBe(size.width);
    expect(bent[1]).toEqual({ x: expect.closeTo(box.x + 0.5 * box.w, 1), y: expect.closeTo(box.y + 0.6 * box.h, 1) });

    const nut = bareNeck(6, 0, 7);
    const nutSize = neckSize(nut, 1180);
    const nutBox = neckBox(nut, nutSize);
    const straight = stringPoints(nut, line, undefined, nutBox, nutSize);
    expect(straight[0]?.x).toBe(0);
    expect(straight[straight.length - 1]?.x).toBe(nutSize.width);

    // It pivots on the nut.
    const fromNut = stringPoints(nut, line, { x: 0.5, y: 0.6 }, nutBox, nutSize);
    expect(fromNut).toHaveLength(4);
    expect(fromNut[1]?.y).toBe(fromNut[0]?.y);
    expect(fromNut[1]?.x).toBeGreaterThan(0);
    expect(fromNut[1]?.x).toBeLessThan(fromNut[2]?.x ?? 0);
  });
});

describe("labelPx", () => {
  it("never sets a label on a sounding note below 24 px, which its contrast on magenta and green needs", () => {
    for (const chars of [1, 2, 3]) expect(labelPx(MIN_ACTIVE_RADIUS, chars)).toBeGreaterThanOrEqual(24);
  });

  it("sets longer labels smaller on the same disc", () => {
    expect(labelPx(25, 1)).toBeGreaterThanOrEqual(labelPx(25, 2));
    expect(labelPx(25, 2)).toBeGreaterThan(labelPx(25, 4));
  });
});

/** Width of the amount as set, 0.44 em a character (e2e/neck.spec.ts measures the real thing). */
const amountHalfWidth = (text: string, px: number): number => (0.44 * px * text.length) / 2;
/** Height of capitals and numerals in the display face, in em. */
const CAP = 0.8;

describe("amountPlace", () => {
  const cases = (["horizontal", "vertical"] as Orientation[]).flatMap((o) =>
    (["right", "left"] as const).flatMap((h) => [1, 2, 3, 4, 5, 6].map((s) => [o, h, s] as const)),
  );

  const amounts = [
    ["1/2", 1],
    ["FULL", 2],
    ["1 1/2", 3],
  ] as const;
  const windows = [
    [5, 12],
    [0, 24],
  ] as const;
  const every = cases.flatMap(([o, h, s]) => amounts.flatMap(([text, frets]) => windows.map(([lo, hi]) => [o, h, s, text, frets, lo, hi] as const)));

  it.each(every)("%s, %s-handed, string %i: %s touches no disc (%i frets up, frets %i to %i)", (orientation, handedness, string, text, frets, lo, hi) => {
    const neck = bareNeck(6, lo, hi, orientation, handedness);
    const box = neckBox(neck, neckSize(neck, orientation === "horizontal" ? 1180 : 900));
    const r = markerRadii(neck, box);
    const spacing = stringSpacing(neck, box);
    const horizontal = orientation === "horizontal";
    const centre = (s: number, fret: number): { x: number; y: number } => {
      const n = neck.fretNumbers.find((f) => f.fret === fret)?.at as { x: number; y: number };
      const across = (s - 0.5) / 6;
      return horizontal ? { x: box.x + n.x * box.w, y: box.y + across * box.h } : { x: box.x + across * box.w, y: box.y + n.y * box.h };
    };
    const origin = centre(string, 9);
    const { at, px } = amountPlace(neck, box, centre(string, 9 + frets), origin, text);
    // Wood type wherever a hand position is shown; the whole neck has less room.
    if (hi === 12) expect(px).toBeGreaterThanOrEqual(orientation === "horizontal" ? 32 : 40);

    const half = { w: amountHalfWidth(text, px), h: (CAP * px) / 2 };
    const clearOf = (c: { x: number; y: number }, radius: number): number => {
      const dx = Math.max(0, Math.abs(c.x - at.x) - half.w);
      const dy = Math.max(0, Math.abs(c.y - at.y) - half.h);
      return Math.hypot(dx, dy) - radius;
    };
    // A context disc on every string and fret, and the bending marker anywhere on its way, one string either way.
    for (let s = 1; s <= 6; s++) for (let f = Math.max(1, lo); f <= hi; f++) expect(clearOf(centre(s, f), r.context), `string ${s} fret ${f}`).toBeGreaterThan(1);
    // With the whole neck in view a sounding ring is wider than a fret, so only the discs can be kept apart.
    if (hi === 12) for (let k = -1; k <= 1; k += 0.1) {
      const c = horizontal ? { x: origin.x, y: origin.y + k * spacing } : { x: origin.x + k * spacing, y: origin.y };
      expect(clearOf(c, durationRadius(r.active)), `bend at ${k.toFixed(1)}`).toBeGreaterThan(1);
    }
  });
});
