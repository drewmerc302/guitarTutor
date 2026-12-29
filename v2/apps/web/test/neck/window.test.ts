import { describe, expect, it } from "vitest";
import { BASE_FRETS, fretsFor, MOST_FRETS, fromNut, widen } from "../../src/neck/window";

describe("how many frets the neck shows for the room it has (CX-09)", () => {
  it("is the camera's 10 up to a drawing 1150 px wide, at the pixels of a window at S = 1", () => {
    expect(BASE_FRETS).toBe(10);
    for (const width of [300, 800, 1000, 1149]) expect(fretsFor(width), String(width)).toBe(10);
  });

  it("grows by a fret for every 115 px more, the length 2.5 strings apart at 46 px asks of it", () => {
    expect(fretsFor(1150)).toBe(10);
    expect(fretsFor(1380)).toBe(12);
    expect(fretsFor(1610)).toBe(14);
  });

  it("stops at 18, however wide the window", () => {
    expect(MOST_FRETS).toBe(18);
    expect(fretsFor(2070)).toBe(18);
    expect(fretsFor(6000)).toBe(18);
  });
});

describe("widening the camera's window to that many frets", () => {
  const last = 24;

  it("leaves a window that is already as wide as asked, and any that is wider, as it is", () => {
    expect(widen({ loFret: 7, hiFret: 16 }, 10, last)).toEqual({ loFret: 7, hiFret: 16 });
    expect(widen({ loFret: 3, hiFret: 15 }, 10, last)).toEqual({ loFret: 3, hiFret: 15 });
  });

  it("adds the frets evenly on both sides, so that every fret the camera showed is still in view", () => {
    expect(widen({ loFret: 7, hiFret: 16 }, 14, last)).toEqual({ loFret: 5, hiFret: 18 });
    const w = widen({ loFret: 7, hiFret: 16 }, 13, last);
    expect(w.hiFret - w.loFret + 1).toBe(13);
    expect(w.loFret).toBeLessThanOrEqual(7);
    expect(w.hiFret).toBeGreaterThanOrEqual(16);
  });

  it("puts what does not fit on one side of the neck on the other", () => {
    expect(widen({ loFret: 1, hiFret: 10 }, 14, last)).toEqual({ loFret: 0, hiFret: 13 });
    expect(widen({ loFret: 15, hiFret: 24 }, 14, last)).toEqual({ loFret: 11, hiFret: 24 });
  });

  it("is the whole neck where the neck has no more frets than that", () => {
    expect(widen({ loFret: 0, hiFret: 11 }, 18, 12)).toEqual({ loFret: 0, hiFret: 12 });
  });

  it("moves only when the camera moves: the same window in, the same window out", () => {
    const planned = { loFret: 7, hiFret: 16 };
    expect(widen(planned, 16, last)).toEqual(widen({ ...planned }, 16, last));
    // A move of the camera by 2 frets moves the wide window by 2 frets, while it is clear of the ends.
    const [a, b] = [widen({ loFret: 7, hiFret: 16 }, 16, last), widen({ loFret: 9, hiFret: 18 }, 16, last)];
    expect([b.loFret - a.loFret, b.hiFret - a.hiFret]).toEqual([2, 2]);
  });

  it("starts at the nut and not at the first fret, so that open strings are behind a nut", () => {
    expect(fromNut({ loFret: 1, hiFret: 10 })).toEqual({ loFret: 0, hiFret: 10 });
    expect(fromNut({ loFret: 2, hiFret: 11 })).toEqual({ loFret: 2, hiFret: 11 });
    expect(fromNut({ loFret: 0, hiFret: 9 })).toEqual({ loFret: 0, hiFret: 9 });
  });
});
