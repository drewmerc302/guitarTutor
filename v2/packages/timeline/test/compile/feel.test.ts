import { describe, expect, test } from "vitest";
import type { Feel } from "@gt/contracts";
import { applyFeel } from "../../src/compile/feel.js";
import { E8, Q, S16, beat, compileOk, handScore, note } from "./helpers.js";

const BAR = 4 * Q;

/** Where each written subdivision of the first two windows lands under a feel. */
function warp(feel: Feel | undefined, step: number): number[] {
  return [0, 1, 2, 3].map((i) => applyFeel(i * step, feel, BAR));
}

describe("compile: swing and triplet feel", () => {
  test("straight (no feel) leaves every tick alone", () => {
    expect(warp(undefined, E8)).toEqual([0, 480, 960, 1440]);
  });

  test.each([
    ["triplet-8th", E8, [0, 640, 960, 1600]],
    ["dotted-8th", E8, [0, 720, 960, 1680]],
    ["scottish-8th", E8, [0, 240, 960, 1200]],
    ["triplet-16th", S16, [0, 320, 480, 800]],
    ["dotted-16th", S16, [0, 360, 480, 840]],
    ["scottish-16th", S16, [0, 120, 480, 600]],
  ] as const)("%s moves the off-beat to its split point and keeps the window edges", (feel, step, expected) => {
    expect(warp(feel, step)).toEqual(expected);
  });

  test("ticks between grid points are warped piecewise linearly", () => {
    // First half of a quarter window: 0..480 maps onto 0..split.
    expect(applyFeel(240, "triplet-8th", BAR)).toBe(320);
    expect(applyFeel(240, "scottish-8th", BAR)).toBe(120);
    // Second half: 480..960 maps onto split..960.
    expect(applyFeel(720, "triplet-8th", BAR)).toBe(800);
    expect(applyFeel(720, "scottish-8th", BAR)).toBe(600);
    // The bar's end never moves.
    expect(applyFeel(BAR, "dotted-8th", BAR)).toBe(BAR);
  });

  test("a partial last window (odd-length bar) and negative ticks are left straight", () => {
    const odd = 3600; // 15/16: three whole quarter windows and a partial one
    expect(applyFeel(2880 + 240, "triplet-8th", odd)).toBe(2880 + 240);
    expect(applyFeel(1920 + 480, "triplet-8th", odd)).toBe(1920 + 640);
    // 16th feels: whole eighth windows up to 3360 swing, the half window 3360..3600 does not.
    expect(applyFeel(2880 + 240, "triplet-16th", odd)).toBe(2880 + 320);
    expect(applyFeel(3360 + 120, "triplet-16th", odd)).toBe(3360 + 120);
    expect(applyFeel(-240, "triplet-8th", BAR)).toBe(-240);
  });

  test("an unknown feel value is ignored", () => {
    expect(applyFeel(480, "shuffle" as Feel, BAR)).toBe(480);
  });

  test("compile applies a bar's scottish feel to event ticks and durations", () => {
    const eighths = [0, 1, 2, 3].map((i) => beat(i * E8, E8, [note(3, 5 + i)]));
    const tl = compileOk(handScore([[[...eighths, beat(2 * Q, 2 * Q, [])]]], [{ tripletFeel: "scottish-8th" }]), "t");
    expect(tl.events.map((e) => [e.tick, e.duration])).toEqual([
      [0, 240],
      [240, 720],
      [960, 240],
      [1200, 720],
    ]);
  });
});
