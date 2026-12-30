import { describe, expect, it } from "vitest";
import { chosenIn, deleteWords, NONE, rangeTo, selectAll, selectedWords, toggle } from "../../src/screens/library/select";
import { importFixture, must, sessionRig } from "../session/rig";

const shown = ["a", "b", "c", "d", "e", "f"];

/** Select mode (UX-13d): what is chosen, by a click, a shift-click and Select all. */
describe("selecting", () => {
  it("a click toggles one row and remembers it as the last", () => {
    const one = toggle(NONE, "b");
    expect([...one.ids]).toEqual(["b"]);
    expect(one.last).toBe("b");
    const none = toggle(one, "b");
    expect([...none.ids]).toEqual([]);
    expect(none.last).toBe("b");
  });

  it("shift-click selects the range from the last row clicked to this one, either way round", () => {
    const down = rangeTo(toggle(NONE, "b"), "e", shown);
    expect([...down.ids].sort()).toEqual(["b", "c", "d", "e"]);
    expect(down.last).toBe("e");
    const up = rangeTo(toggle(NONE, "e"), "b", shown);
    expect([...up.ids].sort()).toEqual(["b", "c", "d", "e"]);
    // What was chosen before stays chosen.
    const more = rangeTo(toggle(toggle(NONE, "a"), "d"), "f", shown);
    expect([...more.ids].sort()).toEqual(["a", "d", "e", "f"]);
  });

  it("shift-click with no row clicked before, or one that is not shown now, is a plain click", () => {
    expect([...rangeTo(NONE, "c", shown).ids]).toEqual(["c"]);
    expect([...rangeTo(toggle(NONE, "zzz"), "c", shown).ids].sort()).toEqual(["c", "zzz"]);
  });

  it("Select all chooses what the list shows now", () => {
    const all = selectAll(shown);
    expect([...all.ids]).toEqual(shown);
  });

  it("counts only what is shown: a row the search has taken off the list is not deleted by Delete", () => {
    const all = selectAll(shown);
    expect(chosenIn(all, ["b", "d"])).toEqual(["b", "d"]);
    expect(chosenIn(all, [])).toEqual([]);
    expect(chosenIn(NONE, shown)).toEqual([]);
  });

  it("says its words", () => {
    expect(selectedWords(0)).toBe("None selected");
    expect(selectedWords(1)).toBe("1 selected");
    expect(selectedWords(37)).toBe("37 selected");
    expect(selectedWords(1, 2)).toBe("1 selected, 2 more not shown");
    expect(selectedWords(0, 2)).toBe("None selected, 2 more not shown");
    expect(deleteWords(37, "song")).toBe("Delete 37 songs");
    expect(deleteWords(1, "item")).toBe("Delete 1 item");
  });
});

describe("Select all follows the search and the kind", () => {
  it("chooses the rows the list shows, whatever the search and the kind have left", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    await importFixture(r, "blues-12bar-bm");
    await importFixture(r, "drop-d-capo2");
    await importFixture(r, "hammer-pull");
    must(r.session.explore.commands.saveLens("Blues box"));
    must(r.session.explore.commands.saveLens("Other box"));
    const ids = (): string[] => getState().rows.map((row) => row.id);

    expect(selectAll(ids()).ids.size).toBe(5);

    commands.setKind("lens");
    expect(selectAll(ids()).ids.size).toBe(2);
    commands.setKind(null);

    commands.setSearch("box");
    expect(selectAll(ids()).ids.size).toBe(2);
    commands.setSearch("blues");
    const blues = selectAll(ids());
    expect(blues.ids.size).toBe(getState().rows.length);
    expect(blues.ids.size).toBeLessThan(5);

    // The search changes after Select all: what is no longer shown is not counted.
    commands.setSearch("");
    const everything = selectAll(ids());
    commands.setKind("song");
    expect(chosenIn(everything, ids())).toHaveLength(3);
    commands.setSearch("zzzz");
    expect(chosenIn(everything, ids())).toEqual([]);
  });
});
