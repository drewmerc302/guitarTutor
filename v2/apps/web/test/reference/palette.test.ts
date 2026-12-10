import type { MarkerColorKey, ToneRole } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { GREY, colorFor, textColorOn, toneRoleColor } from "../../src/reference/palette";

// Typed as a Record over the contract's union: adding a key to MarkerColorKey
// without listing it here fails the type-check, so this list cannot go stale.
const EVERY_KEY: Record<MarkerColorKey, true> = {
  "role:root": true,
  "role:chordTone": true,
  "role:scaleTone": true,
  "role:outside": true,
  "finger:0": true,
  "finger:1": true,
  "finger:2": true,
  "finger:3": true,
  "finger:4": true,
  "inversion:0": true,
  "inversion:1": true,
  "inversion:2": true,
  "shape:C": true,
  "shape:A": true,
  "shape:G": true,
  "shape:E": true,
  "shape:D": true,
};
const keys = Object.keys(EVERY_KEY) as MarkerColorKey[];

const HEX = /^#[0-9a-f]{6}$/i;

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("colorFor", () => {
  it("covers every colour key the contracts allow with a hex colour", () => {
    expect(keys).toHaveLength(17);
    for (const k of keys) expect(colorFor(k), k).toMatch(HEX);
  });

  it("gives every key its own colour, so role and finger keys are visibly distinct", () => {
    const colours = keys.map((k) => colorFor(k).toLowerCase());
    expect(new Set(colours).size).toBe(colours.length);
  });

  it("shares no colour between the role keys and the finger keys", () => {
    const role = new Set(keys.filter((k) => k.startsWith("role:")).map((k) => colorFor(k).toLowerCase()));
    for (const k of keys.filter((k) => k.startsWith("finger:"))) {
      expect(role.has(colorFor(k).toLowerCase()), k).toBe(false);
    }
  });

  it("keeps the marker palette off the grey used for dimmed and visiting markers", () => {
    for (const k of keys) expect(colorFor(k).toLowerCase(), k).not.toBe(GREY.fill.toLowerCase());
  });
});

describe("toneRoleColor", () => {
  const roles: ToneRole[] = ["root", "third", "fifth", "seventh", "extension", "doubling"];

  it("covers every tone role with a distinct hex colour", () => {
    const colours = roles.map((r) => toneRoleColor(r));
    for (const c of colours) expect(c).toMatch(HEX);
    expect(new Set(colours.map((c) => c.toLowerCase())).size).toBe(roles.length);
  });
});

describe("textColorOn", () => {
  it("returns black or white with at least 4.5:1 contrast on every palette colour", () => {
    const fills = [...keys.map((k) => colorFor(k)), GREY.fill, "#ffffff", "#000000", "#808080"];
    for (const f of fills) {
      const t = textColorOn(f);
      expect(["#000000", "#ffffff"]).toContain(t);
      expect(contrast(t, f), f).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("picks black on white and white on black", () => {
    expect(textColorOn("#ffffff")).toBe("#000000");
    expect(textColorOn("#000000")).toBe("#ffffff");
  });
});
