import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DIAL_RADIUS, dialFit, dialSpots } from "../../src/parts/dial";
import { NoteDial } from "../../src/parts/NoteDial";
import { all, parse, type Tag } from "../neck/support/markup";

/** In the order the dial wants them: from the top, a fifth up at a time. */
const FIFTHS = ["A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D"];

const text = (tag: Tag): string => tag.text + tag.children.map(text).join("");

const NOTES = FIFTHS.map((label) => ({ note: { letter: label[0] as "A", accidental: label.endsWith("#") ? (1 as const) : label.length === 2 ? (-1 as const) : (0 as const) }, label }));

describe("the dial's places", () => {
  it("puts the first at the top and goes clockwise in steps of thirty degrees", () => {
    const spots = dialSpots(FIFTHS, 100);
    expect(spots).toHaveLength(12);
    expect(spots[0]).toMatchObject({ item: "A", angle: 0 });
    expect(spots[0]?.x).toBeCloseTo(0);
    expect(spots[0]?.y).toBeCloseTo(-100);
    expect(spots[3]).toMatchObject({ item: "F#", angle: 90 });
    expect(spots[3]?.x).toBeCloseTo(100);
    expect(spots[3]?.y).toBeCloseTo(0);
    expect(spots[6]?.y).toBeCloseTo(100);
    expect(spots[9]?.x).toBeCloseTo(-100);
  });

  it("is wide enough for a target of 44 pixels at every place", () => {
    const [a, b] = dialSpots(FIFTHS, DIAL_RADIUS);
    expect(Math.hypot((a?.x ?? 0) - (b?.x ?? 0), (a?.y ?? 0) - (b?.y ?? 0))).toBeGreaterThanOrEqual(44);
  });
});

describe("NoteDial", () => {
  const draw = (value?: (typeof NOTES)[number]["note"]): Tag =>
    parse(renderToStaticMarkup(createElement(NoteDial, { notes: NOTES, value, onChange: () => undefined, label: "Root" })));

  it("is a group of twelve radio buttons in the order it is given, the chosen one checked", () => {
    const out = draw(NOTES[1]?.note);
    const radios = all(out, (t) => t.name === "input" && t.attrs["type"] === "radio");
    expect(radios).toHaveLength(12);
    const labels = all(out, (t) => t.name === "label" && t.attrs["data-dial"] !== undefined).map(text);
    expect(labels).toEqual(FIFTHS);
    expect(radios.filter((r) => r.attrs["checked"] !== undefined).map((r) => r.attrs["value"])).toEqual(["E"]);
    expect(all(out, (t) => t.attrs["role"] === "radiogroup")[0]?.attrs["aria-label"]).toBe("Root");
  });

  it("checks the first note when none is chosen", () => {
    const out = draw(undefined);
    expect(all(out, (t) => t.name === "input" && t.attrs["checked"] !== undefined).map((r) => r.attrs["value"])).toEqual(["A"]);
  });

  it("writes the chosen note large in the middle, for the eye only: the group already says it", () => {
    const out = draw(NOTES[7]?.note);
    const middle = all(out, (t) => t.attrs["data-part"] === "dial-middle");
    expect(middle).toHaveLength(1);
    expect(text(middle[0] as Tag).trim()).toBe("Bb");
    expect(middle[0]?.attrs["aria-hidden"]).toBe("true");
  });

  it("has an ordinary list beside the dial, in the same order, named for the group", () => {
    const out = draw(NOTES[0]?.note);
    const select = all(out, (t) => t.name === "select")[0];
    expect(select).toBeDefined();
    expect(all(select as Tag, (t) => t.name === "option").map(text)).toEqual(FIFTHS);
    const labelFor = all(out, (t) => t.name === "label" && t.attrs["for"] === select?.attrs["id"])[0];
    expect(labelFor === undefined ? "" : text(labelFor)).toBe("Root, from a list");
  });
});

describe("the dial in the room it has", () => {
  it("keeps its full size where there is room, and gives up the ring where there is not", () => {
    expect(dialFit(328)).toEqual({ radius: DIAL_RADIUS, cell: 48 });
    expect(dialFit(500)).toEqual({ radius: DIAL_RADIUS, cell: 48 });
    // A 320 pixel window leaves a sheet about 262 pixels of room: only the list.
    expect(dialFit(262)).toBeNull();
    expect(dialFit(0)).toBeNull();
  });

  it("shrinks to the room, with cells of 44 pixels at least that never touch their neighbours", () => {
    let seen = 0;
    for (let room = 200; room <= 340; room++) {
      const fit = dialFit(room);
      if (fit === null) continue;
      seen++;
      expect(fit.cell, `room ${room}`).toBeGreaterThanOrEqual(44);
      expect(2 * fit.radius + fit.cell, `room ${room}`).toBeLessThanOrEqual(room);
      const spots = dialSpots(FIFTHS, fit.radius);
      for (const [i, a] of spots.entries()) {
        for (const b of spots.slice(i + 1)) {
          const apart = Math.abs(a.x - b.x) >= fit.cell || Math.abs(a.y - b.y) >= fit.cell;
          expect(apart, `room ${room}: ${a.item} and ${b.item} overlap`).toBe(true);
        }
      }
    }
    expect(seen).toBeGreaterThan(40);
    // Where it fits at all it fits from 286 pixels.
    expect(dialFit(286)).not.toBeNull();
  });
});
