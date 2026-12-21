import { describe, expect, it } from "vitest";
import { rowLabels } from "../../src/screens/library/labels";
import { row } from "./support/draw";

describe("rowLabels", () => {
  it("calls an item by its title, and opens it by title and artist", () => {
    const labels = rowLabels([row(1, { title: "Minor blues in B", artist: "The Fixtures" }), row(2, { title: "Am F C G", artist: null })]);
    expect(labels.get("item-1")).toEqual({ name: "Minor blues in B", open: "Minor blues in B by The Fixtures" });
    expect(labels.get("item-2")).toEqual({ name: "Am F C G", open: "Am F C G" });
  });

  it("tells two items with one title apart by artist", () => {
    const labels = rowLabels([row(1, { title: "Blues", artist: "A" }), row(2, { title: "Blues", artist: "B" }), row(3, { title: "Other", artist: "A" })]);
    expect(labels.get("item-1")?.name).toBe("Blues by A");
    expect(labels.get("item-2")?.name).toBe("Blues by B");
    expect(labels.get("item-3")?.name).toBe("Other");
  });

  it("then by what they came from, then by place", () => {
    const bySource = rowLabels([row(1, { title: "Blues", artist: "A", source: "Guitar Pro 5" }), row(2, { title: "Blues", artist: "A", source: "alphaTex" })]);
    expect(bySource.get("item-1")?.name).toBe("Blues by A, Guitar Pro 5");
    expect(bySource.get("item-2")?.name).toBe("Blues by A, alphaTex");
    const same = rowLabels([row(1, { title: "Blues", artist: null }), row(2, { title: "Blues", artist: null }), row(3, { title: "Blues", artist: null })]);
    expect(same.get("item-1")?.name).toMatch(/^Blues.*1 of 3$/);
    expect(same.get("item-3")?.name).toMatch(/^Blues.*3 of 3$/);
    expect(new Set([...same.values()].map((l) => l.name)).size).toBe(3);
    expect(new Set([...same.values()].map((l) => l.open)).size).toBe(3);
  });

  it("makes names safe and short, and handles two thousand items", () => {
    const hostile = rowLabels([row(1, { title: `x\u202E${"y".repeat(500)}`, artist: `a\u0000${"z".repeat(500)}` })]);
    const label = hostile.get("item-1");
    expect([...(label?.open ?? "")].filter((c) => c === "\u202E" || c.charCodeAt(0) < 9)).toEqual([]);
    expect([...(label?.open ?? "")].length).toBeLessThan(200);
    const many = Array.from({ length: 2000 }, (_, i) => row(i, { title: `Song ${String(i % 50)}`, artist: `Artist ${String(i % 7)}` }));
    const started = performance.now();
    const labels = rowLabels(many);
    expect(labels.size).toBe(2000);
    expect(new Set([...labels.values()].map((l) => l.open)).size).toBe(2000);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
