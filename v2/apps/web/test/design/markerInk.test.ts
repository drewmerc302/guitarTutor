import { describe, expect, it } from "vitest";
import { color, markerInk, multiply, overlayInk } from "../../src/design";
import { EVERY_KEY } from "./keys";

describe("markerInk", () => {
  it("prints every colour key in an ink of the set", () => {
    expect(EVERY_KEY).toHaveLength(17);
    for (const key of EVERY_KEY) expect(Object.keys(color), key).toContain(markerInk(key).fill);
  });

  it("gives the fingers yellow, cyan, magenta and green, each with its numeral", () => {
    expect([1, 2, 3, 4].map((f) => markerInk(`finger:${f as 1 | 2 | 3 | 4}`).fill)).toEqual(["yellow", "cyan", "magenta", "green"]);
    expect([1, 2, 3, 4].map((f) => markerInk(`finger:${f as 1 | 2 | 3 | 4}`).numeral)).toEqual(["1", "2", "3", "4"]);
  });

  it("prints an open string as paper with a heavy outline", () => {
    expect(markerInk("finger:0")).toMatchObject({ fill: "paper", outline: "heavy", label: "ink" });
  });

  it("prints a root as solid ink with a reversed label, and nothing else that way", () => {
    expect(markerInk("role:root")).toMatchObject({ fill: "ink", pattern: "solid", label: "paper" });
    for (const key of EVERY_KEY.filter((k) => k !== "role:root")) expect(markerInk(key).fill, key).not.toBe("ink");
  });

  it("uses scale tone cyan and chord tone yellow, as the Explore overlay does", () => {
    expect(markerInk("role:scaleTone").fill).toBe("cyan");
    expect(markerInk("role:chordTone").fill).toBe("yellow");
  });

  it("tells the members of every family apart without colour", () => {
    for (const family of ["role", "finger", "inversion", "shape"]) {
      const members = EVERY_KEY.filter((k) => k.startsWith(`${family}:`));
      const marks = members.map((k) => {
        const { pattern, outline, label, numeral } = markerInk(k);
        return [pattern, outline, label, numeral].join("/");
      });
      expect(new Set(marks).size, `${family}: ${marks.join(" ")}`).toBe(members.length);
    }
  });
});

describe("overlayInk", () => {
  it("prints the intersection of two lenses in what their inks give overprinted", () => {
    const [a, b, both] = [overlayInk("a"), overlayInk("b"), overlayInk("both")];
    expect(new Set([a, b, both]).size).toBe(3);
    expect(color[both]).toBe(multiply(color[a], color[b]));
  });
});
