import { describe, expect, it } from "vitest";
import { dropIndex, edgeWords, keyMove, movedWords, type Cell } from "../../src/screens/library/reorder";

describe("keyMove", () => {
  it("moves one place with the arrow keys", () => {
    expect(keyMove("ArrowLeft", 2, 4)).toBe(1);
    expect(keyMove("ArrowUp", 2, 4)).toBe(1);
    expect(keyMove("ArrowRight", 2, 4)).toBe(3);
    expect(keyMove("ArrowDown", 2, 4)).toBe(3);
  });

  it("goes to the ends with Home and End", () => {
    expect(keyMove("Home", 2, 4)).toBe(0);
    expect(keyMove("End", 1, 4)).toBe(3);
  });

  it("does not move past the ends, nor for other keys", () => {
    expect(keyMove("ArrowLeft", 0, 4)).toBeNull();
    expect(keyMove("ArrowRight", 3, 4)).toBeNull();
    expect(keyMove("Home", 0, 4)).toBeNull();
    expect(keyMove("End", 3, 4)).toBeNull();
    expect(keyMove("a", 1, 4)).toBeNull();
    expect(keyMove("Enter", 1, 4)).toBeNull();
    expect(keyMove("ArrowRight", 0, 1)).toBeNull();
  });
});

describe("dropIndex", () => {
  // Two rows of three, 100 wide and 200 tall, a 10 pixel gap.
  const grid: Cell[] = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({ id, x: (i % 3) * 110, y: Math.floor(i / 3) * 210, width: 100, height: 200 }));

  it("lands before a chord when the pointer is on its left half, after it on its right half", () => {
    expect(dropIndex({ x: 10, y: 100 }, grid, "f")).toBe(0);
    expect(dropIndex({ x: 90, y: 100 }, grid, "f")).toBe(1);
    expect(dropIndex({ x: 200, y: 100 }, grid, "f")).toBe(2);
  });

  it("counts places among the other chords: after the dragged one's own place nothing shifts", () => {
    // Dragging "a" onto the right half of "b": a leaves, b is first, a goes second.
    expect(dropIndex({ x: 190, y: 100 }, grid, "a")).toBe(1);
    // Onto its own cell: it stays where it was.
    expect(dropIndex({ x: 40, y: 100 }, grid, "a")).toBe(0);
    expect(dropIndex({ x: 150, y: 100 }, grid, "a")).toBe(0);
  });

  it("finds the row of the pointer in a wrapped lane", () => {
    expect(dropIndex({ x: 10, y: 300 }, grid, "a")).toBe(2);
    expect(dropIndex({ x: 320, y: 300 }, grid, "a")).toBe(5);
  });

  it("goes to the end when the pointer is beyond the last chord, and to the start before the first", () => {
    expect(dropIndex({ x: 900, y: 300 }, grid, "a")).toBe(5);
    expect(dropIndex({ x: -50, y: -50 }, grid, "f")).toBe(0);
  });

  it("has only one place for a lone chord", () => {
    expect(dropIndex({ x: 10, y: 10 }, [{ id: "a", x: 0, y: 0, width: 100, height: 200 }], "a")).toBe(0);
  });
});

describe("movedWords", () => {
  it("says the new place", () => {
    expect(movedWords("Am7", 1, 4)).toBe("Am7 is now chord 2 of 4.");
    expect(movedWords("C", 0, 32)).toBe("C is now chord 1 of 32.");
  });
});

describe("edgeWords", () => {
  it("says that a chord cannot go further, instead of staying silent", () => {
    expect(edgeWords("Am7", "first")).toBe("Am7 is already the first chord.");
    expect(edgeWords("C", "last")).toBe("C is already the last chord.");
  });
});
