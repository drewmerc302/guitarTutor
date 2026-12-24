import { describe, expect, test } from "vitest";
import type { ActiveMarker, MarkerSettings, Timeline } from "@gt/contracts";
import { LAST_STRING_BENDING_DOWN, VIBRATO_RATE_HZ } from "../../lens/src/frame/constants.js";
import { BEND_FLIP_AFTER_STRING } from "../src/constants.js";
import { markerVMs, neckVM, nowPlayingVM } from "../src/index.js";
import { frameOf, prepare } from "./helpers.js";

/** Rules of how the neck draws that only the design's text held before (2026-12-24). */
const piece = prepare("bend-full");
const held = frameOf(piece, 3360);
const base = held.active[0];
if (base === undefined) throw new Error("no active marker");
const settings: MarkerSettings = { depiction: "across", labels: "degree", colorBy: "role" };
const neck = neckVM({ instrument: piece.timeline.instrument, viewport: held.camera, orientation: "horizontal", handedness: "right" });

const drawn = (patch: Partial<ActiveMarker>) => {
  const still = { ...base };
  delete still.bend;
  delete still.vibrato;
  delete still.slide;
  const frame = { ...held, active: [{ ...still, pitchOffset: 0, ...patch }] };
  const marker = markerVMs(frame, neck, settings, { key: piece.key, instrument: piece.timeline.instrument }).find((m) => m.kind === "active");
  if (marker === undefined) throw new Error("no active marker drawn");
  return marker;
};

describe("vibrato", () => {
  const peak = { phase: 0.5, depth: 0.35 };

  test("wobbles to one side only, the side the string bends to: strings 1 to 3 toward the low strings, the rest toward the high", () => {
    for (const string of [1, 2, 3]) expect(drawn({ string, vibrato: peak }).displacement.across, `string ${string}`).toBeCloseTo(0.35, 9);
    for (const string of [4, 5, 6]) expect(drawn({ string, vibrato: peak }).displacement.across, `string ${string}`).toBeCloseTo(-0.35, 9);
    for (const phase of [0, 0.25, 0.75, 0.99]) expect(drawn({ string: 2, vibrato: { phase, depth: 0.35 } }).displacement.across).toBeGreaterThanOrEqual(0);
  });

  test("adds to a bend on the same note", () => {
    const { displacement } = drawn({ string: 3, pitchOffset: 1, vibrato: { phase: 0.5, depth: 0.2 } });
    expect(displacement.across).toBeCloseTo(0.7, 9);
  });

  test("runs at 5.5 Hz when slight and 6.5 Hz when wide", () => {
    expect(VIBRATO_RATE_HZ).toEqual({ slight: 5.5, wide: 6.5 });
  });
});

test("the engine and the view models agree on the string where bends change side", () => {
  expect(LAST_STRING_BENDING_DOWN).toBe(BEND_FLIP_AFTER_STRING);
});

test("a dead note, a ghost note and a natural harmonic change the marker's shape and keep its color", () => {
  const plain = drawn({});
  expect(plain.shape).toBe("circle");
  for (const [flags, shape] of [
    [{ dead: true }, "cross"],
    [{ ghost: true }, "bracket"],
    [{ harmonic: { kind: "natural", value: 12 } }, "diamond"],
  ] as const) {
    const marker = drawn({ flags: { ...base.flags, ...flags } });
    expect(marker.shape).toBe(shape);
    expect(marker.colorKey).toBe(plain.colorKey);
  }
});

test("the form grid is for pieces of 12 to 32 bars that have chords", () => {
  const blues = prepare("blues-12bar-bm").timeline;
  const bar = blues.bars[0];
  if (bar === undefined) throw new Error("no bar");
  const length = bar.endTick - bar.startTick;
  const chord = { startTick: 0, endTick: length, chord: { root: { letter: "B", accidental: 0 }, quality: "m" }, source: "file" } satisfies Timeline["chords"][number];
  const grid = (count: number, chords: Timeline["chords"]) => {
    const bars = Array.from({ length: count }, (_, i) => ({ ...bar, index: i, sourceBar: i, startTick: i * length, endTick: (i + 1) * length }));
    return nowPlayingVM({ title: "x", artist: null }, { ...blues, bars, chords }, 0, 0).formGrid;
  };
  for (const count of [12, 32]) expect(grid(count, [chord])?.cells, `${count} bars`).toHaveLength(count);
  for (const count of [11, 33]) expect(grid(count, [chord]), `${count} bars`).toBeNull();
  expect(grid(16, [])).toBeNull();
});
