import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { LibraryScreen } from "../../src/screens/library";
import { all } from "../neck/support/markup";
import { draw, listed, row } from "./support/draw";

const rows = [row(1), row(2, { lastPlayed: "2026-12-20", stoppedAt: 9 }), row(3)];
/** The opening tags of the rows, without what names each one. */
const items = async () => {
  const { tag } = await draw(createElement(LibraryScreen), { state: { library: listed(rows) } });
  return all(tag, (t) => t.name === "li" && t.attrs["data-row-id"] !== undefined);
};

describe("hidden", () => {
  it("marks the row with a stop and no other", async () => {
    const marks = (await items()).map((t) => JSON.stringify({ ...t.attrs, "data-row-id": "" }));
    expect(marks).toHaveLength(3);
    expect(marks[1]).not.toBe(marks[0]);
    expect(marks[2]).toBe(marks[0]);
  });
});
