import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DIAL_RADIUS, dialSpots, fifths } from "../../src/screens/explore/dial";
import { RootDial } from "../../src/screens/explore/RootDial";
import { all, parse, type Tag } from "../neck/support/markup";

const SEMITONES = ["A", "Bb", "B", "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab"];

const text = (tag: Tag): string => tag.text + tag.children.map(text).join("");

describe("the circle of fifths", () => {
  it("lays twelve notes, listed a semitone apart from the first, up a fifth at a time", () => {
    expect(fifths(SEMITONES)).toEqual(["A", "E", "B", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D"]);
  });

  it("leaves a list that is not twelve long as it is", () => {
    expect(fifths(["A", "B"])).toEqual(["A", "B"]);
  });

  it("puts the first at the top and goes clockwise in steps of thirty degrees", () => {
    const spots = dialSpots(fifths(SEMITONES), 100);
    expect(spots).toHaveLength(12);
    expect(spots[0]).toMatchObject({ item: "A", angle: 0 });
    expect(spots[0]?.x).toBeCloseTo(0);
    expect(spots[0]?.y).toBeCloseTo(-100);
    expect(spots[3]).toMatchObject({ item: "Gb", angle: 90 });
    expect(spots[3]?.x).toBeCloseTo(100);
    expect(spots[3]?.y).toBeCloseTo(0);
    expect(spots[6]?.y).toBeCloseTo(100);
    expect(spots[9]?.x).toBeCloseTo(-100);
  });

  it("is wide enough for a target of 44 pixels at every place", () => {
    const [a, b] = dialSpots(SEMITONES, DIAL_RADIUS);
    expect(Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0))).toBeGreaterThanOrEqual(44);
  });
});

const ROOTS = SEMITONES.map((label) => ({ note: { letter: label[0] as "A", accidental: label.length === 2 ? (-1 as const) : (0 as const) }, label }));

describe("RootDial", () => {
  const draw = (value?: (typeof ROOTS)[number]["note"]): Tag =>
    parse(renderToStaticMarkup(createElement(RootDial, { roots: ROOTS, value, onChange: () => undefined, label: "Root" })));

  it("is a group of twelve radio buttons in the order of the circle, the chosen one checked", () => {
    const out = draw(ROOTS[7]?.note);
    const radios = all(out, (t) => t.name === "input" && t.attrs["type"] === "radio");
    expect(radios).toHaveLength(12);
    const labels = all(out, (t) => t.name === "label" && t.attrs["data-dial"] !== undefined).map(text);
    expect(labels).toEqual(["A", "E", "B", "Gb", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D"]);
    expect(radios.filter((r) => r.attrs["checked"] !== undefined).map((r) => r.attrs["value"])).toEqual(["E"]);
    expect(all(out, (t) => t.attrs["role"] === "radiogroup")[0]?.attrs["aria-label"]).toBe("Root");
  });

  it("checks the first note when no root is chosen: the key's own", () => {
    const out = draw(undefined);
    expect(all(out, (t) => t.name === "input" && t.attrs["checked"] !== undefined).map((r) => r.attrs["value"])).toEqual(["A"]);
  });

  it("has an ordinary list beside the dial, in semitone order", () => {
    const out = draw(ROOTS[0]?.note);
    const select = all(out, (t) => t.name === "select")[0];
    expect(select).toBeDefined();
    expect(all(select as Tag, (t) => t.name === "option").map(text)).toEqual(SEMITONES);
    const labelFor = all(out, (t) => t.name === "label" && t.attrs["for"] === select?.attrs["id"])[0];
    expect(labelFor === undefined ? "" : text(labelFor)).toMatch(/list/i);
  });
});
