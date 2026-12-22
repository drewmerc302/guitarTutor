import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { LibraryScreen } from "../../src/screens/library";
import { draw, listed, row } from "./support/draw";

/** The line under a row says what it is, when it was last played and where it stopped (UX-10a); the demo piece is marked. */
const screen = createElement(LibraryScreen);
const shown = async (patch: Parameters<typeof row>[1]): Promise<string> => (await draw(screen, { state: { library: listed([row(1, patch)]) } })).text;

describe("where you stopped", () => {
  it("is said after what it is and when it was last played", async () => {
    expect(await shown({ source: "alphaTex", lastPlayed: "2026-12-20", stoppedAt: 9 })).toMatch(/alphaTex.*Played 20 Dec 2026.*stopped at bar 9/);
  });

  it("is left out for a row that has none", async () => {
    expect(await shown({ lastPlayed: "2026-12-20" })).not.toMatch(/stopped/i);
  });

  it("is said for a piece that has no last-played day, too", async () => {
    expect(await shown({ stoppedAt: 4 })).toMatch(/Not played yet.*stopped at bar 4/);
  });
});

describe("the demo piece", () => {
  it("is marked Demo in its row, and no other row is", async () => {
    const demo = await draw(screen, { state: { library: { ...listed([row(1, { demo: true, title: "Minor blues in B", artist: null })]), demo: { id: "item-1", here: true } } } });
    expect(demo.text).toMatch(/Minor blues in B.*Demo/);
    const plain = await draw(screen, { state: { library: listed([row(1), row(2)]) } });
    expect(plain.text).not.toContain("Demo");
  });
});
