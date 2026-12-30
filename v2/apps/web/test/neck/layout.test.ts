import type { Handedness, NeckVM, Orientation, Point } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import {
  MIN_ACTIVE_RADIUS,
  MIN_CONTEXT_RADIUS,
  amountPlace,
  durationRadius,
  badgeOffset,
  fretNumberWidth,
  shownFretNumbers,
  labelLeast,
  labelPx,
  markerLimit,
  markerRadii,
  markerScale,
  fromTriangle,
  pickHead,
  neckBox,
  neckSize,
  numberAt,
  openAt,
  openRoom,
  ringRadius,
  SLIP,
  soundingRings,
  soundingRoom,
  stringPoints,
  stringSpacing,
  stringWeight,
  toDrawing,
} from "../../src/neck/layout";
import { fmt, toPx } from "../../src/reference/geometry";
import { leastHeight } from "../../src/neck/height";
import { neckVM } from "@gt/viewmodels";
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

describe("numberAt", () => {
  const cases = (["horizontal", "vertical"] as Orientation[]).flatMap((o) => (["right", "left"] as Handedness[]).map((h) => [o, h] as const));
  it.each(cases)("sets the fret numbers of a %s, %s-handed neck clear of every string and inside the drawing", (orientation, handedness) => {
    const neck = bareNeck(6, 5, 12, orientation, handedness);
    const size = neckSize(neck, 900);
    const box = neckBox(neck, size);
    for (const n of neck.fretNumbers) {
      const at = numberAt(neck, toPx(n.at, box));
      // Half the width of two digits, and half their height, at 24 px.
      const [across, half, end] = orientation === "horizontal" ? [at.y, 10, size.height] : [at.x, 11, size.width];
      const lines = neck.stringLines.map((s) => toPx(s.line.from, box)).map((p) => (orientation === "horizontal" ? p.y : p.x));
      expect(Math.min(...lines.map((l) => Math.abs(l - across)))).toBeGreaterThan(half + 8);
      expect(across - half).toBeGreaterThanOrEqual(0);
      expect(across + half).toBeLessThanOrEqual(end);
    }
  });
});

describe("behind the nut", () => {
  it("is as wide as a sounding open string needs with its ring whole, and no wider", () => {
    for (const height of [250, 300, 340, 500]) {
      const neck = bareNeck(6, 0, 10);
      const box = neckBox(neck, { width: 1180, height });
      const { active } = markerRadii(neck, box);
      expect(openRoom(neck, height), String(height)).toBeGreaterThanOrEqual(active + 16 - 1e-9);
      expect(openAt(neck, height), String(height)).toBeLessThan(48);
    }
  });

  it("is narrower on a whole neck, about as wide as its first fret", () => {
    const neck = bareNeck(6, 0, 24);
    const size = { width: 1100, height: 300 };
    const box = neckBox(neck, size);
    const nut = toDrawing(neck, box, size, neck.nut?.line.from as Point).x;
    const first = toDrawing(neck, box, size, neck.fretWires[0]?.line.from as Point).x;
    expect(nut).toBeCloseTo(62, 0);
    expect(nut).toBeLessThan(1.3 * (first - nut));
  });
});

describe("shownFretNumbers (DX-07)", () => {
  const INLAYS = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
  /** The numbers drawn for a neck of frets `lo` to `hi` in a drawing `width` pixels long. */
  const shown = (lo: number, hi: number, width: number): { fret: number; x: number; w: number }[] => {
    const neck = bareNeck(6, lo, hi);
    const box = neckBox(neck, { width, height: 300 });
    return shownFretNumbers(neck, box).map((n) => ({ fret: n.fret, x: n.at.x, w: fretNumberWidth(n.label) }));
  };
  /** Pairs of numbers whose boxes touch. */
  const touching = (numbers: { fret: number; x: number; w: number }[]): string[] => {
    const sorted = [...numbers].sort((a, b) => a.x - b.x);
    return sorted.slice(1).flatMap((n, i) => {
      const before = sorted[i] as { fret: number; x: number; w: number };
      return n.x - before.x < (n.w + before.w) / 2 ? [`${String(before.fret)} and ${String(n.fret)}`] : [];
    });
  };

  it("numbers every fret where every number fits its fret: 12 and 24 frets, drawn wide", () => {
    expect(shown(0, 12, 1180).map((n) => n.fret)).toEqual(bareNeck(6, 0, 12).fretNumbers.map((n) => n.fret));
    expect(shown(0, 24, 4000).map((n) => n.fret)).toEqual(bareNeck(6, 0, 24).fretNumbers.map((n) => n.fret));
  });

  it("numbers only the inlay frets where the frets are too narrow for every number: 12 and 24 frets, drawn narrow", () => {
    for (const [lo, hi, width] of [
      [0, 24, 1000],
      [0, 24, 900],
      [0, 12, 330],
    ] as const) {
      const frets = shown(lo, hi, width).map((n) => n.fret);
      expect(frets.length, `${String(lo)} to ${String(hi)} in ${String(width)}`).toBeGreaterThan(0);
      for (const f of frets) expect(INLAYS, `${String(lo)} to ${String(hi)} in ${String(width)}: fret ${String(f)}`).toContain(f);
      expect(frets).toContain(12);
    }
    // With a capo on 2 the numbers stay with the dots: the octave of the neck is the tenth fret from the capo.
    const neck = neckVM({ instrument: { tuning: [64, 59, 55, 50, 45, 40], capo: 2, frets: 22 }, viewport: { loFret: 0, hiFret: 22 }, orientation: "horizontal", handedness: "right" });
    const frets = shownFretNumbers(neck, neckBox(neck, { width: 900, height: 300 })).map((n) => n.fret + 2);
    expect(frets).toContain(12);
    for (const f of frets) expect(INLAYS).toContain(f);
  });

  it("never draws two numbers that touch, from a cramped drawing to a roomy one", () => {
    for (const [lo, hi] of [
      [0, 12],
      [0, 24],
      [5, 17],
    ] as const)
      for (const width of [200, 330, 600, 1000, 1400, 2000, 3000, 6000]) expect(touching(shown(lo, hi, width)), `${String(lo)} to ${String(hi)} in ${String(width)}`).toEqual([]);
  });

  it("is all or the inlays, nothing in between: a neck that has room for all of them shows all", () => {
    for (const width of [400, 800, 1200, 1600, 2400, 3200, 4000]) {
      const frets = shown(0, 24, width).map((n) => n.fret);
      const all = bareNeck(6, 0, 24).fretNumbers.map((n) => n.fret);
      if (frets.length !== all.length) for (const f of frets) expect(INLAYS).toContain(f);
    }
  });

  it("numbers every fret of an upright neck, whose numbers stand one over another", () => {
    const neck = bareNeck(6, 0, 12, "vertical");
    const box = neckBox(neck, neckSize(neck, 900));
    expect(shownFretNumbers(neck, box).map((n) => n.fret)).toEqual(neck.fretNumbers.map((n) => n.fret));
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

  it("never sets a label of one or two characters below 16 px, the least the fit rule allows (04 section 3.1), even on the smallest marker at 26 px between the strings", () => {
    for (const radius of [MIN_CONTEXT_RADIUS * 0.867, MIN_CONTEXT_RADIUS, 17]) for (const chars of [1, 2]) expect(labelPx(radius, chars), `${String(radius)} ${String(chars)}`).toBeGreaterThanOrEqual(16);
  });

  it("sets longer labels smaller on the same disc", () => {
    expect(labelPx(25, 1)).toBeGreaterThanOrEqual(labelPx(25, 2));
    expect(labelPx(25, 2)).toBeGreaterThan(labelPx(25, 4));
  });
});

/** Widths of amounts as set, in em, measured in Chromium (e2e/neck.spec.ts checks the real thing). */
const AMOUNT_WIDTH = { "1/2": 1.18, FULL: 1.7, "1 1/2": 1.67 } as const;
const amountHalfWidth = (text: keyof typeof AMOUNT_WIDTH, px: number): number => (AMOUNT_WIDTH[text] * px) / 2;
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
  /** First and last fret in view, and the fret the bend starts from. */
  const windows = [
    [5, 12, 9],
    [0, 24, 9],
    [0, 24, 21],
  ] as const;
  const every = cases.flatMap(([o, h, s]) => amounts.flatMap(([text, frets]) => windows.map(([lo, hi, from]) => [o, h, s, text, frets, lo, hi, from] as const)));

  it.each(every)("%s, %s-handed, string %i: %s is large and touches nothing (%i frets up, frets %i to %i, from fret %i)", (orientation, handedness, string, text, frets, lo, hi, from) => {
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
    const origin = centre(string, from);
    const { at, px } = amountPlace(neck, box, centre(string, from + frets), origin, text);
    expect(px).toBeGreaterThanOrEqual(24);
    // Wood type wherever a hand position is shown.
    if (hi === 12) expect(px).toBeGreaterThanOrEqual(orientation === "horizontal" ? 32 : 40);

    const half = { w: amountHalfWidth(text, px), h: (CAP * px) / 2 };
    const clearOf = (c: { x: number; y: number }, radius: number): number => {
      const dx = Math.max(0, Math.abs(c.x - at.x) - half.w);
      const dy = Math.max(0, Math.abs(c.y - at.y) - half.h);
      return Math.hypot(dx, dy) - radius;
    };
    // A context disc on every string and fret, and the bending marker anywhere on its way, one string either way.
    for (let s = 1; s <= 6; s++) for (let f = Math.max(1, lo); f <= hi; f++) expect(clearOf(centre(s, f), r.context), `string ${s} fret ${f}`).toBeGreaterThan(1);
    for (let k = -1; k <= 1; k += 0.1) {
      const c = horizontal ? { x: origin.x, y: origin.y + k * spacing } : { x: origin.x + k * spacing, y: origin.y };
      expect(clearOf(c, durationRadius(r.active)), `bend at ${k.toFixed(1)}`).toBeGreaterThan(1);
    }
    // Inside the drawing.
    const size = neckSize(neck, orientation === "horizontal" ? 1180 : 900);
    expect(Math.min(at.x - half.w, at.y - half.h, size.width - at.x - half.w, size.height - at.y - half.h)).toBeGreaterThanOrEqual(0);
  });
});

describe("markerRadii with the strings closer than 30 px (CX-03)", () => {
  const boxOf = (lane: number): { x: number; y: number; w: number; h: number } => ({ x: 98, y: 20, w: 1000, h: 6 * lane });

  it("keeps today's sizes down to 30 px between the strings", () => {
    const neck = bareNeck(6, 3, 9);
    for (const lane of [46, 40, 36, 30]) {
      const r = markerRadii(neck, boxOf(lane));
      expect(r.context, `${lane}`).toBeGreaterThanOrEqual(MIN_CONTEXT_RADIUS);
      expect(r.active, `${lane}`).toBeGreaterThanOrEqual(MIN_ACTIVE_RADIUS);
    }
    expect(markerRadii(neck, boxOf(30))).toEqual(markerRadii(neck, boxOf(36)));
  });

  it("scales down with the spacing below that: a 24 px marker at the 26 px floor", () => {
    const neck = bareNeck(6, 3, 9);
    expect(markerScale(26)).toBeCloseTo(26 / 30, 5);
    expect(markerScale(40)).toBe(1);
    const r = markerRadii(neck, boxOf(26));
    expect(r.context * 2).toBeCloseTo(24.3, 0);
    expect(r.active * 2).toBeCloseTo(31.2, 0);
    // Still a gap between the discs of neighboring strings.
    expect(26 - 2 * r.context).toBeGreaterThan(0);
    expect(markerRadii(neck, boxOf(28)).context).toBeGreaterThan(r.context);
  });
});

describe("the rings round a marker with the strings close together (CX-03, a11y 5)", () => {
  it("keep their full offsets from 30 px between the strings, as they were", () => {
    for (const spacing of [30, 36, 46, 60]) {
      expect(ringRadius(21, spacing, 10), `${spacing}`).toBe(31);
      expect(ringRadius(21, spacing, 7), `${spacing}`).toBe(28);
    }
  });

  it("close in with the spacing below that, to 2 px from the marker at the 26 px floor, and never jump", () => {
    const radius = markerRadii(bareNeck(6, 3, 9), { x: 98, y: 20, w: 1000, h: 6 * 26 }).context;
    expect(ringRadius(radius, 26, 10) - radius).toBeCloseTo(2, 5);
    expect(ringRadius(radius, 26, 7) - radius).toBeCloseTo(2, 5);
    let last = ringRadius(radius, 26, 10);
    for (let spacing = 26; spacing <= 30; spacing += 0.5) {
      const now = ringRadius(radius, spacing, 10);
      expect(now, `${spacing}`).toBeGreaterThanOrEqual(last);
      expect(now - last, `${spacing}`).toBeLessThan(2.5);
      last = now;
    }
    expect(ringRadius(radius, 30, 10)).toBe(radius + 10);
  });

  it("keep the print of a label at 11 px or more on the smallest markers, at 26 px between the strings", () => {
    const neck = bareNeck(6, 3, 9);
    const r = markerRadii(neck, { x: 98, y: 20, w: 1000, h: 6 * 26 });
    for (const chars of [1, 2]) {
      expect(labelPx(r.context, chars), `context, ${chars}`).toBeGreaterThanOrEqual(11);
      expect(labelPx(r.active, chars), `active, ${chars}`).toBeGreaterThanOrEqual(11);
    }
  });
});

describe("a sounding note's rings, from 20 to 46 px between the strings", () => {
  /** Marker radii where the strings are `spacing` apart and the frets are wide. */
  const radiiAt = (spacing: number): { context: number; active: number } => markerRadii(bareNeck(6, 3, 9), { x: 98, y: 20, w: 1000, h: 6 * spacing });
  /** How far a plain marker on the next string reaches: its disc and half its 3 px edge, never past half the space. */
  const contextReach = (spacing: number): number => Math.min(markerLimit(spacing), radiiAt(spacing).context + 1.5);
  /** The outer edge of the disc a sounding note is drawn with: slipped and heavy-edged with room, thin-edged and in register without. */
  const discReach = (rings: { disc: number; tight: boolean }): number => (rings.tight ? rings.disc + 0.75 : rings.disc * (1 + SLIP) + 2.5);
  const spacings = Array.from({ length: 27 }, (_, i) => 20 + i);

  it("are as they were where nothing is near: the duration ring 12 px out, 4 px wide, paper 2 px past it", () => {
    for (const spacing of [26, 30, 34, 46, 60]) {
      const r = radiiAt(spacing).active;
      const room = soundingRoom({ x: 0, y: 0 }, r, spacing, [{ x: 200, y: spacing, reach: contextReach(spacing), sounding: false }]);
      expect(room, `${spacing}`).toBe(r + 16);
      expect(soundingRings(r, room, spacing), `${spacing}`).toEqual({ disc: r, ring: durationRadius(r), stroke: 4, paper: r + 16, tight: false });
    }
  });

  it("stop 2 px short of a marker on the next string at the same fret, the paper round them included", () => {
    for (const spacing of spacings) {
      const r = radiiAt(spacing).active;
      const reach = contextReach(spacing);
      const room = soundingRoom({ x: 0, y: 0 }, r, spacing, [
        { x: 0, y: spacing, reach, sounding: false },
        { x: 0, y: -spacing, reach, sounding: false },
      ]);
      expect(room, `${spacing}`).toBeLessThanOrEqual(spacing - reach - 2 + 1e-9);
      const rings = soundingRings(r, room, spacing);
      expect(rings.paper, `paper at ${spacing}`).toBeLessThanOrEqual(room + 1e-9);
      expect(rings.ring + rings.stroke / 2, `ring at ${spacing}`).toBeLessThanOrEqual(rings.paper + 1e-9);
      expect(discReach(rings), `disc at ${spacing}`).toBeLessThanOrEqual(rings.ring - rings.stroke / 2 + 1e-9);
      // Still the note that sounds: at least half its size, and all of it where the strings are 46 apart.
      expect(rings.disc, `disc at ${spacing}`).toBeGreaterThanOrEqual(0.5 * r);
    }
    const wide = radiiAt(46).active;
    expect(soundingRings(wide, soundingRoom({ x: 0, y: 0 }, wide, 46, [{ x: 0, y: 46, reach: contextReach(46), sounding: false }]), 46).disc).toBeGreaterThanOrEqual(0.85 * wide);
  });

  it("share the space evenly with a note sounding on the next string", () => {
    for (const spacing of spacings) {
      const r = radiiAt(spacing).active;
      const room = soundingRoom({ x: 0, y: 0 }, r, spacing, [{ x: 0, y: spacing, reach: r + 16, sounding: true }]);
      expect(room, `${spacing}`).toBeCloseTo((spacing - 2) / 2, 9);
      expect(2 * soundingRings(r, room, spacing).paper + 2, `${spacing}`).toBeLessThanOrEqual(spacing + 1e-9);
    }
  });

  it("never take less than half the space, and leave a marker at the same place (the note it lands on) out", () => {
    for (const spacing of spacings) {
      const r = radiiAt(spacing).active;
      expect(soundingRoom({ x: 0, y: 0 }, r, spacing, [{ x: 0, y: spacing, reach: spacing, sounding: false }]), `${spacing}`).toBeCloseTo(markerLimit(spacing), 9);
      // Below the usual least every marker keeps to half the space, as J78 has it.
      expect(soundingRoom({ x: 0, y: 0 }, r, spacing, [{ x: 0.2, y: 0, reach: r, sounding: false }]), `${spacing}`).toBe(spacing < 26 ? markerLimit(spacing) : r + 16);
    }
  });

  it("let the paper round the note grow with the room, without a jump", () => {
    for (const spacing of [27, 34, 46]) {
      const r = radiiAt(spacing).active;
      let last = soundingRings(r, markerLimit(spacing), spacing).paper;
      for (let room = markerLimit(spacing); room <= r + 20; room += 0.25) {
        const rings = soundingRings(r, room, spacing);
        expect(rings.paper, `${spacing}, ${room}`).toBeGreaterThanOrEqual(last);
        expect(rings.paper - last, `${spacing}, ${room}`).toBeLessThanOrEqual(0.25 + 1e-9);
        expect(rings.ring, `${spacing}, ${room}`).toBeLessThanOrEqual(durationRadius(r));
        last = rings.paper;
      }
    }
  });
});

describe("tighter strings on a short window (J78, CX-03)", () => {
  const spacingAt = (strings: number, height: number): number => {
    const neck = bareNeck(strings, 0, 8);
    return stringSpacing(neck, neckBox(neck, { width: 1000, height }));
  };

  it("has a least height of 20 px between the strings for short windows, 26 otherwise", () => {
    expect(leastHeight(6)).toBe(220);
    expect(leastHeight(6, true)).toBe(172);
    expect(leastHeight(7, true)).toBe(192);
    expect(spacingAt(6, leastHeight(6, true))).toBeCloseTo(20, 5);
    expect(spacingAt(6, leastHeight(6))).toBeCloseTo(26, 5);
    expect(spacingAt(7, leastHeight(7, true))).toBeCloseTo(20, 5);
  });

  it("closes the margins round the strings with the height, evenly, so the spacing never jumps and is never under 20", () => {
    let last = spacingAt(6, leastHeight(6, true));
    for (let h = leastHeight(6, true) + 1; h <= 340; h++) {
      const s = spacingAt(6, h);
      expect(s, String(h)).toBeGreaterThanOrEqual(20 - 1e-9);
      expect(s, String(h)).toBeGreaterThanOrEqual(last - 1e-9);
      expect(s - last, String(h)).toBeLessThan(0.5);
      last = s;
    }
  });

  it("keeps the markers on their scale below 26 (capped so that they never touch), with labels of at least 11 px", () => {
    const neck = bareNeck(6, 0, 8);
    const box = neckBox(neck, { width: 1000, height: leastHeight(6, true) });
    const radii = markerRadii(neck, box);
    expect(radii.active).toBeLessThanOrEqual(markerLimit(20));
    expect(labelPx(radii.active, 2, labelLeast(20))).toBeGreaterThanOrEqual(11);
    expect(ringRadius(radii.active, 20, 10)).toBe(radii.active + 2);
  });
});

describe("markers that never touch on a short window (J78 round 5)", () => {
  const boxAt = (strings: number, height: number): ReturnType<typeof neckBox> => neckBox(bareNeck(strings, 0, 8), { width: 1000, height });

  it("keeps the radius of every marker at most (spacing - 2) / 2 where the strings are closer than 26 px, so 2 px of paper stay between neighbors", () => {
    const neck = bareNeck(6, 0, 8);
    for (let h = leastHeight(6, true); h < leastHeight(6); h += 4) {
      const box = boxAt(6, h);
      const spacing = stringSpacing(neck, box);
      const r = markerRadii(neck, box);
      expect(markerLimit(spacing), String(h)).toBeCloseTo((spacing - 2) / 2, 9);
      expect(r.active, `active at ${String(h)}`).toBeLessThanOrEqual(markerLimit(spacing) + 1e-9);
      expect(r.context, `context at ${String(h)}`).toBeLessThanOrEqual(markerLimit(spacing) + 1e-9);
    }
  });

  it("leaves the markers as they were from 26 px on", () => {
    const neck = bareNeck(6, 0, 8);
    for (const h of [leastHeight(6), 260, 300, 340]) {
      const box = boxAt(6, h);
      const spacing = stringSpacing(neck, box);
      expect(markerRadii(neck, box).active, String(h)).toBeCloseTo(Math.max(0.415 * Math.min(spacing, 1e9), MIN_ACTIVE_RADIUS * markerScale(spacing)), 0);
    }
  });

  it("sets a label no smaller than the least it is given: 11 px on a short window, 16 otherwise", () => {
    expect(labelPx(6, 2, 11)).toBeGreaterThanOrEqual(11);
    expect(labelPx(9.1, 2, 11)).toBeGreaterThanOrEqual(11);
    expect(labelPx(9.1, 2, 11)).toBeLessThan(16);
    expect(labelPx(9.1, 2)).toBe(16);
    expect(labelLeast(20.25)).toBe(11);
    expect(labelLeast(26)).toBe(16);
  });

  it("puts the finger badge where it covers no marker, on the left, and on the side away from a neighbor", () => {
    const at = { x: 100, y: 100 };
    const covers = (o: Point, d: { x: number; y: number; r: number }, w = 26): boolean => {
      const [cx, cy] = [at.x + o.x, at.y + o.y];
      return Math.hypot(Math.min(Math.max(d.x, cx - w / 2), cx + w / 2) - d.x, Math.min(Math.max(d.y, cy - 11), cy + 11) - d.y) < d.r;
    };
    const own = { ...at, r: 9 };
    const free = badgeOffset(at, 9, [], 14, 26);
    expect(free.x).toBeLessThan(0);
    expect(covers(free, own)).toBe(false);
    const below = { x: 100, y: 120.25, r: 9 };
    const away = badgeOffset(at, 9, [below], 14, 26);
    expect(away.y).toBeLessThanOrEqual(0);
    expect(covers(away, below)).toBe(false);
    expect(covers(away, own)).toBe(false);
    const above = { x: 100, y: 79.75, r: 9 };
    const side = badgeOffset(at, 9, [below, above], 14, 26);
    expect(side.y).toBe(0);
    expect(covers(side, below)).toBe(false);
    expect(covers(side, above)).toBe(false);
    expect(covers(side, own)).toBe(false);
  });

  it("puts a finger badge where it covers no marker on either neighboring string, from 20 to 46 px between the strings", () => {
    const at = { x: 0, y: 0 };
    const radiiAt = (spacing: number): { context: number; active: number } => markerRadii(bareNeck(6, 3, 9), { x: 98, y: 20, w: 1000, h: 6 * spacing });
    /** Nearest part of a badge `w` wide at `o` to a disc, less its radius: negative where the badge covers it. */
    const room = (o: Point, d: { x: number; y: number; r: number }, w: number): number =>
      Math.hypot(Math.min(Math.max(d.x, o.x - w / 2), o.x + w / 2) - d.x, Math.min(Math.max(d.y, o.y - 11), o.y + 11) - d.y) - d.r;
    for (let spacing = 20; spacing <= 46; spacing++) {
      const r = radiiAt(spacing);
      // Every marker reaches half the space at most (2 px of paper between neighbors); the badge's own marker is a sounding note.
      const reach = Math.min(markerLimit(spacing), r.context + 1.5);
      const own = Math.min(markerLimit(spacing), r.active);
      // Where the badge goes with nothing near: under the marker and to the left, as it always was, over the edge of its own marker but not its middle.
      const first = { x: -(own + 8) * Math.SQRT1_2, y: (own + 8) * Math.SQRT1_2 };
      for (const w of [18, 26]) {
        expect(badgeOffset(at, 0, [], own + 8, w, first), `nothing near at ${spacing}`).toEqual({ x: fmt(first.x), y: fmt(first.y) });
        for (const fret of [50, 70, 90]) {
          // Both neighboring strings, at the same fret and at the frets either side.
          const others = [-fret, 0, fret].flatMap((x) => [-spacing, spacing].map((y) => ({ x, y, r: reach })));
          const where = badgeOffset(at, 0, others, own + 8, w, first);
          for (const o of others) expect(room(where, o, w), `${spacing} px, frets ${fret} px, ${w} wide, the marker at ${o.x},${o.y}`).toBeGreaterThanOrEqual(0);
          expect(room(where, { ...at, r: 0 }, w), `${spacing} px, frets ${fret} px, ${w} wide, the middle of its own marker`).toBeGreaterThanOrEqual(0);
        }
        // And with markers on its own string at the frets either side too.
        const all = [-90, 0, 90].flatMap((x) => [-spacing, 0, spacing].map((y) => ({ x, y, r: reach }))).filter((o) => o.x !== 0 || o.y !== 0);
        const where = badgeOffset(at, 0, all, own + 8, w, first);
        for (const o of all) expect(room(where, o, w), `${spacing} px, all round, ${w} wide, the marker at ${o.x},${o.y}`).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe("the arrowhead of the pick order", () => {
  /** No part of the head is nearer a marker than the marker reaches, the paper round it included. */
  const clear = (head: readonly [Point, Point, Point], discs: readonly { x: number; y: number; r: number }[]): void => {
    for (const d of discs) expect(fromTriangle(d, head)).toBeGreaterThanOrEqual(d.r + 0.75);
  };
  const length = ([tip, a, b]: readonly [Point, Point, Point]): number => Math.hypot(tip.x - (a.x + b.x) / 2, tip.y - (a.y + b.y) / 2);

  it("is at its full size where there is room, its tip at the edge of the last marker", () => {
    const discs = [{ x: 0, y: 0, r: 16 }, { x: 0, y: 70, r: 16 }];
    const head = pickHead({ x: 0, y: 70 }, { x: 0, y: 0 }, discs);
    expect(head).not.toBeNull();
    if (head === null) return;
    clear(head, discs);
    expect(length(head)).toBeCloseTo(12, 1);
    expect(head[0].y).toBeCloseTo(17.25, 1);
  });

  it("shrinks to a smaller gap, and keeps off a third marker beside the line", () => {
    const pair = [{ x: 0, y: 0, r: 12 }, { x: 0, y: 34, r: 12 }];
    const head = pickHead({ x: 0, y: 34 }, { x: 0, y: 0 }, pair);
    expect(head).not.toBeNull();
    if (head === null) return;
    clear(head, pair);
    expect(length(head)).toBeLessThan(10);
    expect(length(head)).toBeGreaterThanOrEqual(7);
    const beside = [{ x: 0, y: 0, r: 16 }, { x: 0, y: 70, r: 16 }, { x: 20, y: 24, r: 16 }];
    const near = pickHead({ x: 0, y: 70 }, { x: 0, y: 0 }, beside);
    if (near !== null) clear(near, beside);
  });

  it("is left out where the gap is too small for a head that can be read", () => {
    // Strings 20 px apart, markers of radius 9: 2 px between them.
    expect(pickHead({ x: 0, y: 20 }, { x: 0, y: 0 }, [{ x: 0, y: 0, r: 9 }, { x: 0, y: 20, r: 9 }])).toBeNull();
  });
});
