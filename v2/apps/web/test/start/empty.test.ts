import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { LibraryScreen } from "../../src/screens/library";
import { PlayScreen } from "../../src/screens/play";
import { ProgressPage } from "../../src/screens/practice";
import { progressSeen } from "../../src/session";
import { part, all, type Tag } from "../neck/support/markup";
import { buttons, byName, draw, listed, row, tagText } from "../library/support/draw";

/**
 * The empty screens (UX-06a): one sentence, the main action, something to try, and a faded, dashed, labeled example
 * that cannot be focused or pressed. One yellow button at most, as on every screen.
 */
const yellow = (tag: Tag): string[] => all(tag, (t) => (t.attrs.class ?? "").split(" ").includes("op-go")).map(tagText);

/** The example is a picture: hidden from a reader, inert, labeled, and made of nothing that could be pressed. */
function expectExample(tag: Tag, of: string): void {
  const [example, ...more] = part(tag, "example");
  expect(more).toEqual([]);
  expect(example?.attrs["aria-hidden"]).toBe("true");
  expect(example?.attrs.inert).toBeDefined();
  expect(tagText(example as Tag)).toContain(`Example of ${of}`);
  expect(all(example as Tag, (t) => ["button", "a", "input", "select", "textarea"].includes(t.name) || t.attrs.tabindex !== undefined)).toEqual([]);
}

const demoRow = row(0, { id: "demo", title: "Minor blues in B", artist: null, source: "Demo", demo: true });

describe("Play with nothing open", () => {
  const play = createElement(PlayScreen);
  const state = (rows: readonly ReturnType<typeof row>[], here: boolean) => ({ play: { status: "empty" as const }, library: { ...listed(rows), demo: { id: "demo", here, all: here } } });

  it("says what a tab does here, adds a file, and tries the demo blues as the one yellow button, with an example of a tab", async () => {
    const { tag, text } = await draw(play, { state: state([demoRow], true) });
    expect(text).toContain("A tab scrolls past while the neck shows where your fingers go.");
    expect(buttons(tag)).toEqual(expect.arrayContaining(["Add a file", "Try the demo song"]));
    expect(yellow(tag)).toEqual(["Try the demo song"]);
    expect(text).toContain("All your songs");
    expectExample(tag, "a tab");
  });

  it("offers to bring the demo piece back when it was deleted, and then has no yellow button", async () => {
    const { tag } = await draw(play, { state: state([], false) });
    expect(buttons(tag)).toEqual(expect.arrayContaining(["Add a file", "Bring back the demo songs"]));
    expect(buttons(tag)).not.toContain("Try the demo song");
    expect(yellow(tag)).toEqual([]);
    expectExample(tag, "a tab");
  });

  it("is the list of songs, not this, when there are songs of the player's own", async () => {
    const { tag, text } = await draw(play, { state: state([row(1), demoRow], true) });
    expect(text).toContain("Song number 1");
    expect(part(tag, "example")).toEqual([]);
  });
});

describe("the page of songs", () => {
  const library = createElement(LibraryScreen);

  it("empty says what lives here, adds a file, brings the demo piece back, and shows an example of the list", async () => {
    const { tag, text } = await draw(library, { state: { library: { ...listed([]), demo: { id: "demo", here: false, all: false } } } });
    expect(text).toContain("No songs yet.");
    expect(buttons(tag)).toEqual(expect.arrayContaining(["Add a file", "Bring back the demo songs"]));
    expect(yellow(tag)).toEqual([]);
    expectExample(tag, "your songs");
  });

  it("with only the demo piece in it is a list like any other", async () => {
    const { tag, text } = await draw(library, { state: { library: { ...listed([demoRow]), demo: { id: "demo", here: true, all: true } } } });
    expect(part(tag, "example")).toEqual([]);
    expect(text).toContain("Minor blues in B");
    expect(text).toContain("Demo");
  });

  it("with no saved views says to save one from Practice, goes there, and shows an example of a saved view", async () => {
    const { tag, text } = await draw(createElement(LibraryScreen, { shelf: "saved" }), { state: { library: { ...listed([row(1, { kind: "exercise" })]), kind: "lens" as const, rows: [] as never[], total: 1 } } });
    expect(text).toContain("No saved views yet. An interval you save in Practice appears here.");
    expect(buttons(tag)).toContain("Go to Practice");
    expectExample(tag, "a saved view");
  });

  it("with a search that matches nothing says what was searched for, clears it, and offers the closest names", async () => {
    const rows = [row(1, { title: "Minor blues in B" }), row(2, { title: "Autumn leaves" })];
    const { tag, text } = await draw(library, { state: { library: { ...listed(rows), rows: [] as never[], search: "mnor blus", matches: { songs: { count: 0, near: false }, saved: { count: 0, near: false } }, closest: { songs: [row(1, { title: "Minor blues in B", artist: "The Paper Boats" })], saved: [] } } } });
    expect(text).toContain("Nothing matches \u201cmnor blus\u201d.");
    expect(buttons(tag)).toContain("Clear the search");
    expect(buttons(tag)).toContain("Minor blues in B, The Paper Boats, Animated tab");
    expect(buttons(tag)).not.toContain("Autumn leaves");
  });
});

describe("Progress with no sessions", () => {
  it("on a first visit says what is tracked, over an example that cannot be pressed; then that there is nothing to fill in, and leads to the drills", async () => {
    const first = await draw(createElement(ProgressPage));
    expect(first.text).toContain("Your practice is tracked here automatically");
    const [example] = part(first.tag, "example");
    expect(example?.attrs.inert).toBeDefined();
    expect(example === undefined ? 0 : part(example, "tempos").length).toBe(1);
    progressSeen.set("yes");
    const { tag, text } = await draw(createElement(ProgressPage));
    progressSeen.set("no");
    expect(text).toContain("Nothing to fill in: practice anything for a minute and it is logged by itself.");
    expect(byName(tag, "a").map((a) => a.attrs.href)).toContain("#/practice");
    expect(part(tag, "example")).toHaveLength(0);
  });
});

describe("every empty screen", () => {
  it("has the example once and no more than one yellow button", async () => {
    const screens = [createElement(PlayScreen), createElement(LibraryScreen)];
    for (const node of screens) {
      const { tag } = await draw(node, { state: { play: { status: "empty" as const }, library: { ...listed([]), demo: { id: "demo", here: false, all: false } } } });
      expect(part(tag, "example")).toHaveLength(1);
      expect(yellow(tag).length).toBeLessThanOrEqual(1);
      expect(byName(tag, "h1")).toHaveLength(1);
    }
  });
});
