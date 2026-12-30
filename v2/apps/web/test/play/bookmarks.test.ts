import { describe, expect, it } from "vitest";
import { offeredName } from "../../src/screens/play/BookmarkField";
import { flagPlaces, flagRooms, sectionBoxes } from "../../src/screens/play/SongMap";

describe("a bookmark's words", () => {
  it("offers the part of the song, else the bar", () => {
    expect(offeredName("Solo 1", 55)).toBe("Solo 1");
    expect(offeredName(null, 55)).toBe("Bar 55");
    expect(offeredName("  ", 55)).toBe("Bar 55");
  });
});

describe("the flags on the song map", () => {
  const apart = (places: number[], by: number): boolean => places.every((p, i) => i === 0 || p - (places[i - 1] ?? 0) >= by - 0.001);

  it("stand over their bars, pushed apart where they are neighbors, inside the strip", () => {
    expect(flagPlaces([50], 10, 1000, 24)).toEqual([490]);
    const near = flagPlaces([50, 51, 52], 10, 1000, 24);
    expect(apart(near, 24)).toBe(true);
    const ends = flagPlaces([1, 1, 100, 100], 10, 1000, 24);
    expect(apart(ends, 24)).toBe(true);
    expect([ends[0], ends[3]]).toEqual([0, 976]);
  });

  it("overlap evenly when there is no room for all of them", () => {
    const many = flagPlaces(Array.from({ length: 100 }, (_, i) => i + 1), 1, 100, 24);
    expect(many[0]).toBe(0);
    expect(many[99]).toBeCloseTo(76);
    expect(apart(many, 76 / 99)).toBe(true);
  });
});

describe("the names of the bookmarks on the song map", () => {
  it("reach to the next flag: whole, cut, or left out where three letters do not fit", () => {
    expect(flagRooms(["Solo", "The long bend", "Run"], [0, 100, 180], 200, 8)).toEqual([
      { width: 100, text: true, whole: true },
      { width: 80, text: true, whole: false },
      { width: 20, text: false, whole: false },
    ]);
  });
});

describe("the names of the sections on the song map", () => {
  it("reach to the next one, and leave only the tick where three letters do not fit", () => {
    const boxes = sectionBoxes(
      [
        { name: "Intro", bar: 1 },
        { name: "Verse", bar: 9 },
        { name: "A", bar: 11 },
        { name: "Solo", bar: 13 },
      ],
      10,
      160,
      8,
    );
    expect(boxes).toEqual([
      { left: 0, width: 80, text: true },
      { left: 80, width: 20, text: false },
      { left: 100, width: 20, text: true },
      { left: 120, width: 40, text: true },
    ]);
  });
});
