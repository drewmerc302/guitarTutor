import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { StartScreen } from "../../src/screens/start";
import { all, type Tag } from "../neck/support/markup";
import { byName, draw, tagText } from "../library/support/draw";

/** The start page (UX-05a): the headline, one sentence, three doors, the line about sound, one link. Nothing else. */
const screen = createElement(StartScreen);
const demo = (here: boolean) => ({ library: { demo: { id: "demo", here } } });

describe("the start page", () => {
  it("holds a headline, one sentence, three doors, the line about sound and one link, and nothing else", async () => {
    const { tag, text } = await draw(screen, { state: demo(true) });
    expect(byName(tag, "h1")).toHaveLength(1);
    expect(byName(tag, "p").map(tagText)).toEqual([
      "Learn the notes, drill with a click, or play along with a tab. Choose one to begin.",
      "Nothing makes a sound until you press something.",
      // The link's own line.
      "Already have a file? Add it in the Library",
    ]);
    expect(byName(tag, "button")).toHaveLength(3);
    expect(byName(tag, "a")).toHaveLength(1);
    expect(all(tag, (t) => ["input", "select", "textarea", "form"].includes(t.name))).toEqual([]);
    expect(text).not.toMatch(/sign up|log in|tour|welcome back/i);
  });

  it("names each door by its title and where it goes", async () => {
    const { tag } = await draw(screen, { state: demo(true) });
    // The name is the title; where it goes and what is on it are its description (a11y 6), so the three are not run together.
    const doors = byName(tag, "button");
    const byId = (id: string) => all(tag, (t) => t.attrs.id === id);
    expect(doors.map((d) => tagText(byId(d.attrs["aria-labelledby"] ?? "")[0] as Tag))).toEqual(["Learn a scale or chord", "Practice with a click", "Play along with a tab"]);
    const said = doors.map((d) => {
      const id = d.attrs["aria-describedby"] ?? "";
      const described = all(tag, (t) => t.attrs.id === id);
      expect(described, id).toHaveLength(1);
      // tagText puts a space between nodes, so a hidden full stop between two spans reads "Explore ." here.
      return tagText(described[0] as Tag).replace(/\s+\./g, ".");
    });
    expect(said).toEqual([
      "Opens Explore. A minor pentatonic, box 1, on the neck.",
      "Opens Practice. A minor pentatonic, box 1, at 80 bpm, ready to start.",
      "Opens Play. Minor blues in B, paused at bar 1, at full speed.",
    ]);
  });

  it("says in each door what opens, in the words of what does open", async () => {
    const { text } = await draw(screen, { state: demo(true) });
    expect(text).toContain("A minor pentatonic, box 1, on the neck");
    expect(text).toContain("A minor pentatonic, box 1, at 80 bpm, ready to start");
    expect(text).toContain("Minor blues in B, paused at bar 1, at full speed");
  });

  it("says what Play will open with when the demo piece is gone", async () => {
    const { text } = await draw(screen, { state: demo(false) });
    expect(text).not.toContain("Minor blues in B");
    expect(text).toContain("Add a file of your own to play along with");
  });

  it("draws each door as one command, the whole card, and none of them yellow", async () => {
    const { tag } = await draw(screen, { state: demo(true) });
    for (const door of byName(tag, "button")) {
      expect(door.attrs["data-control"]).toBe("command");
      expect(door.attrs.class).not.toContain("op-go");
    }
  });

  it("has one link, for people who already have a file, to the Library", async () => {
    const { tag } = await draw(screen, { state: demo(true) });
    const link = byName(tag, "a")[0];
    expect(link?.attrs.href).toBe("#/library");
    expect(tagText(link ?? tag)).toBe("Already have a file? Add it in the Library");
  });
});
