import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { ProgressionBuilder } from "../../src/screens/library/ProgressionBuilder";
import type { Session } from "../../src/session";
import { all } from "../neck/support/markup";
import { must, sessionRig } from "../session/rig";
import { buttons, byName, byRole, draw, nameOf, tagText } from "./support/draw";

const builder = createElement(ProgressionBuilder, { onBack: () => undefined });

/** A session whose builder holds these chords, in G major. */
async function building(chords: readonly string[], setup: (session: Session) => void = () => undefined): Promise<Session> {
  const { session } = await sessionRig();
  session.library.commands.setProgressionKey({ letter: "G", accidental: 0 }, "ionian");
  for (const name of chords) must(session.library.commands.addChord(name));
  setup(session);
  return session;
}

const lane = async (session: Session) => {
  const drawn = await draw(builder, { from: session });
  const list = byName(drawn.tag, "ol").find((o) => o.attrs["aria-label"] === "Chords in order");
  return { ...drawn, cells: list === undefined ? [] : byName(list, "li") };
};

describe("the progression builder", () => {
  it("has a heading the focus can be put on when the view opens, and the lane's own heading for when the lane is empty", async () => {
    const { tag } = await draw(builder, { from: await building([]) });
    expect(byName(tag, "h1")[0]?.attrs.tabindex).toBe("-1");
    expect(all(tag, (t) => t.attrs["data-lane-heading"] !== undefined && t.attrs.tabindex === "-1")).toHaveLength(1);
  });

  it("offers to move a chord earlier or later, and says at either end that it cannot go further", async () => {
    const { cells } = await lane(await building(["G", "Em", "C"]));
    const [first, middle, last] = cells;
    const find = (cell: typeof first, name: string) => byName(cell ?? { name: "", attrs: {}, children: [], text: "" }, "button").find((b) => nameOf(b) === name);
    expect(find(first, "Earlier: G, chord 1 of 3")?.attrs["aria-disabled"]).toBe("true");
    expect(find(first, "Later: G, chord 1 of 3")?.attrs["aria-disabled"]).toBeUndefined();
    expect(find(middle, "Earlier: Em, chord 2 of 3")?.attrs["aria-disabled"]).toBeUndefined();
    expect(find(last, "Later: C, chord 3 of 3")?.attrs["aria-disabled"]).toBe("true");
    // aria-disabled, not disabled: the button keeps the focus and can say why nothing happened.
    expect(find(first, "Earlier: G, chord 1 of 3")?.attrs.disabled).toBeUndefined();
  });

  it("offers the key and the mode, and the chords of the key with their numerals", async () => {
    const { tag, text } = await draw(builder, { from: await building([]) });
    const selects = byName(tag, "select");
    expect(selects).toHaveLength(4);
    expect(byName(selects[0] ?? tag, "option")).toHaveLength(12);
    const labels = byName(tag, "label").map((l) => l.text);
    expect(labels).toEqual(expect.arrayContaining(["Key", "Mode", "Start from a preset"]));
    const palette = byName(tag, "ul").find((u) => u.attrs["aria-label"] === "Chords of this key");
    const chips = palette === undefined ? [] : byName(palette, "button");
    expect(chips).toHaveLength(7);
    // What a button says is the start of what it is called, and the rest says what it does.
    expect(chips.slice(0, 6).map(nameOf)).toEqual(["G I, add to the progression", "Am ii, add to the progression", "Bm iii, add to the progression", "C IV, add to the progression", "D V, add to the progression", "Em vi, add to the progression"]);
    for (const chip of chips) expect(nameOf(chip).startsWith(tagText(chip))).toBe(true);
    expect(text).toContain("G major");
  });

  it("says what to do while there are no chords, and offers neither Play nor Save", async () => {
    const { text, tag } = await draw(builder, { from: await building([]) });
    expect(text).toContain("No chords yet. Choose a chord above, or start from a preset.");
    const find = (name: string) => byName(tag, "button").find((b) => nameOf(b) === name);
    // Not `disabled`: the button keeps the focus, and a visible line says why it does nothing.
    for (const name of ["Open in Play", "Save", "Clear all chords"]) {
      const button = find(name);
      expect(button?.attrs.disabled, name).toBeUndefined();
      expect(button?.attrs["aria-disabled"], name).toBe("true");
      const reason = all(tag, (t) => t.attrs.id !== undefined && t.attrs.id === button?.attrs["aria-describedby"]);
      expect(reason, name).toHaveLength(1);
      expect(tagText(reason[0] ?? tag), name).toMatch(/chord/i);
    }
  });

  it("names the keys of the Move hint", async () => {
    const { text } = await lane(await building(["G", "C"]));
    expect(text).toMatch(/left and right arrow keys, Home or End/);
  });

  it("shows each chord with its numeral, its voicing as n of N, and what to do with it", async () => {
    const { cells, text } = await lane(await building(["G", "Em", "C", "D7"]));
    expect(cells).toHaveLength(4);
    const first = cells[0];
    if (first === undefined) throw new Error("no chord");
    expect(all(first, (t) => t.attrs.role === "img")).toHaveLength(1);
    // In the order they are seen, and each named for its chord and its place.
    expect(buttons(first)).toEqual([
      "Move G, chord 1 of 4",
      "Remove G, chord 1 of 4",
      "Earlier: G, chord 1 of 4",
      "Later: G, chord 1 of 4",
      "Minus, fewer bars for G, chord 1 of 4",
      "Plus, more bars for G, chord 1 of 4",
      "Next voicing for G, chord 1 of 4",
    ]);
    expect(buttons(cells[3] ?? first)).toContain("Remove D7, chord 4 of 4");
    // A button that shows a word is called by it; one that shows a sign is called by what people say for it.
    const shown = byName(first, "button").map((b) => [tagText(b), nameOf(b)]);
    expect(shown).toContainEqual(["Remove", "Remove G, chord 1 of 4"]);
    expect(shown).toContainEqual(["−", "Minus, fewer bars for G, chord 1 of 4"]);
    expect(shown).toContainEqual(["+", "Plus, more bars for G, chord 1 of 4"]);
    expect(text).toMatch(/1 of \d+/);
    const numerals = cells.map((c) => all(c, (t) => t.attrs["data-part"] === "numeral").map((t) => t.text).join(""));
    expect(numerals).toEqual(["I", "vi", "IV", "V7"]);
  });

  it("says how many bars each chord lasts, and the total", async () => {
    const session = await building(["G", "Em"], (s) => s.library.commands.setBars(s.library.getState().progression.chords[1]?.id ?? "", 3));
    const { cells, text } = await lane(session);
    expect(cells.map((c) => all(c, (t) => t.attrs["data-part"] === "bars").map((o) => o.text).join(""))).toEqual(["1 bar", "3 bars"]);
    expect(text).toContain("4 bars, 2 chords");
  });

  it("marks a locked voicing with a checked box, named for its chord", async () => {
    const session = await building(["G", "Em"], (s) => s.library.commands.cycleVoicing(s.library.getState().progression.chords[1]?.id ?? ""));
    const { cells } = await lane(session);
    const boxes = cells.map((c) => all(c, (t) => t.attrs.type === "checkbox")[0]);
    expect(boxes.map((b) => b?.attrs["aria-label"])).toEqual(["Lock voicing for G, chord 1 of 2, off", "Lock voicing for Em, chord 2 of 2, on"]);
    expect(boxes.map((b) => b?.attrs.checked !== undefined)).toEqual([false, true]);
  });

  it("lists the scales that fit each chord", async () => {
    const session = await building(["Em"]);
    const { cells } = await lane(session);
    const names = all(cells[0] ?? { name: "", attrs: {}, children: [], text: "" }, (t) => t.attrs["data-part"] === "scale").map((t) => t.text);
    expect(names.length).toBeGreaterThan(0);
    expect(names.join(" ")).toMatch(/E (minor|natural minor|dorian|phrygian)|pentatonic/i);
  });

  it("holds one chord, and thirty-two", async () => {
    const one = await lane(await building(["Am"]));
    expect(one.cells).toHaveLength(1);
    expect(one.text).toContain("1 bar, 1 chord");
    const many = await lane(await building(Array.from({ length: 32 }, (_, i) => ["G", "Em", "C", "D"][i % 4] ?? "G")));
    expect(many.cells).toHaveLength(32);
    expect(many.text).toContain("32 bars, 32 chords");
    // One chord diagram a chord; the glyphs of the controls are not drawings, and the circle of fifths is not the lane.
    expect(byName(many.tag, "svg").filter((s) => s.attrs["data-glyph"] === undefined && s.attrs["aria-label"] !== "Circle of fifths").length).toBe(32);
  });

  it("starts from a preset: the list is the session's list", async () => {
    const session = await building([]);
    const presets = session.library.getState().progression.presets;
    const { tag } = await draw(builder, { from: session });
    const select = byName(tag, "select").find((s) => s.attrs.id !== undefined && byName(s, "option").length === presets.length + 1);
    expect(select).toBeDefined();
  });

  it("shows why a chord was refused, next to the box it was typed in", async () => {
    const session = await building([], (s) => void s.library.commands.addChord("Q9"));
    const { tag, text } = await draw(builder, { from: session });
    expect(text).toMatch(/Q9/);
    const field = all(tag, (t) => t.name === "input" && t.attrs["aria-invalid"] === "true");
    expect(field).toHaveLength(1);
  });

  it("goes back to the list, and saves or plays what it holds", async () => {
    const { tag } = await draw(builder, { from: await building(["G", "C"]) });
    expect(buttons(tag)).toEqual(expect.arrayContaining(["Back to the Library", "Open in Play", "Save", "Clear all chords"]));
    // One region says what happened to the lane, and nothing else on it is live.
    expect(byRole(tag, "status")).toHaveLength(1);
    expect(byName(tag, "output").filter((o) => !(o.attrs.class ?? "").includes("op-stepper"))).toHaveLength(0);
    // The lane does not switch announcements off; the kit's own checkboxes keep their (empty) notes live, which is theirs to decide.
    const lane = byName(tag, "section").find((n) => n.attrs["aria-label"] === "The progression");
    expect(lane).toBeDefined();
    expect(all(lane ?? tag, (t) => t.attrs["aria-live"] === "off")).toHaveLength(0);
  });
});
