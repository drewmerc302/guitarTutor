import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { StartScreen } from "../../src/screens/start";
import { all, type Tag } from "../neck/support/markup";
import { byName, draw, tagText } from "../library/support/draw";

/** The start page (UX-05a): the headline, one sentence, two doors, the line about sound, one link. Nothing else. */
const screen = createElement(StartScreen);
const demo = (here: boolean) => ({ library: { demo: { id: "demo", here, all: here } } });

describe("the start page", () => {
  it("holds a headline, one sentence, two doors, the line about sound and one link, and nothing else", async () => {
    const { tag, text } = await draw(screen, { state: demo(true) });
    expect(byName(tag, "h1")).toHaveLength(1);
    expect(byName(tag, "p").map(tagText)).toEqual([
      "Learn the notes and drill them with a click, or play along with a song. Choose one to begin.",
      "Nothing makes a sound until you press something.",
      // The link's own line.
      "Already have a tab of a song? Add it here",
    ]);
    expect(byName(tag, "button")).toHaveLength(2);
    expect(byName(tag, "a")).toHaveLength(1);
    expect(all(tag, (t) => ["input", "select", "textarea", "form"].includes(t.name))).toEqual([]);
    expect(text).not.toMatch(/sign up|log in|tour|welcome back/i);
  });

  it("names each door by its title and where it goes", async () => {
    const { tag } = await draw(screen, { state: demo(true) });
    // The name is the title; where it goes and what is on it are its description (a11y 6), so the three are not run together.
    const doors = byName(tag, "button");
    const byId = (id: string) => all(tag, (t) => t.attrs.id === id);
    expect(doors.map((d) => tagText(byId(d.attrs["aria-labelledby"] ?? "")[0] as Tag))).toEqual(["Practice a scale or chord", "Play along with a song"]);
    const said = doors.map((d) => {
      const id = d.attrs["aria-describedby"] ?? "";
      const described = all(tag, (t) => t.attrs.id === id);
      expect(described, id).toHaveLength(1);
      // tagText puts a space between nodes, so a hidden full stop between two spans reads "Explore ." here.
      return tagText(described[0] as Tag).replace(/\s+\./g, ".");
    });
    expect(said).toEqual([
      "Opens Practice. A minor pentatonic, box 1, on the neck, at 80 bpm, ready to start.",
      "Opens Songs. Amazing Grace, paused at bar 1, at full speed.",
    ]);
  });

  it("says in each door what opens, in the words of what does open", async () => {
    const { text } = await draw(screen, { state: demo(true) });
    expect(text).toContain("A minor pentatonic, box 1, on the neck, at 80 bpm, ready to start");
    expect(text).toContain("Amazing Grace, paused at bar 1, at full speed");
  });

  it("says what Play will open with when the demo piece is gone", async () => {
    const { text } = await draw(screen, { state: demo(false) });
    expect(text).not.toContain("Amazing Grace");
    expect(text).toContain("Add a file of your own to play along with");
  });

  it("draws each door as one command, the whole card, and none of them yellow", async () => {
    const { tag } = await draw(screen, { state: demo(true) });
    for (const door of byName(tag, "button")) {
      expect(door.attrs["data-control"]).toBe("command");
      expect(door.attrs.class).not.toContain("op-go");
    }
  });

  it("has one link, for people who already have a file, to their songs", async () => {
    const { tag } = await draw(screen, { state: demo(true) });
    const link = byName(tag, "a")[0];
    expect(link?.attrs.href).toBe("#/library");
    expect(tagText(link ?? tag)).toBe("Already have a tab of a song? Add it here");
  });
});
