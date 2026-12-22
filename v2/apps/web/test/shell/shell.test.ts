import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionProvider, type LayoutClass, type Screen, type ShellState } from "../../src/session";
import { NotFound, Shell } from "../../src/shell";
import { all, parse, type Tag } from "../neck/support/markup";
import { fakeSession, type FakeSession } from "../session/fake";

const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const named = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);

interface Setup {
  screen?: Screen;
  layout?: LayoutClass;
  shell?: Partial<ShellState>;
  instrument?: Partial<ShellState["instrument"]>;
  stage?: boolean;
}

async function draw({ screen = "library", layout = "stand", shell = {}, instrument = {}, stage = false }: Setup = {}): Promise<{ page: Tag; fake: FakeSession }> {
  const fake = await fakeSession();
  const base = fake.session.shell.getState();
  fake.set("shell", { screen, layout, ...shell, instrument: { ...base.instrument, ...instrument } });
  fake.set("play", { stage });
  const child: ReactElement = createElement("h1", null, "The screen");
  const markup = renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, createElement(Shell, null, child)));
  return { page: parse(markup), fake };
}

describe("the frame", () => {
  it("has real links to the four screens, and marks the current one for a screen reader", async () => {
    const { page } = await draw({ screen: "explore" });
    const nav = named(page, "nav").filter((n) => n.attrs["aria-label"] === "Main");
    expect(nav).toHaveLength(1);
    const links = named(nav[0] as Tag, "a");
    expect(links.map((a) => [words(a), a.attrs.href])).toEqual([
      ["Explore", "#/explore"],
      ["Practice", "#/practice"],
      ["Play", "#/play"],
      ["Library", "#/library"],
    ]);
    expect(links.filter((a) => a.attrs["aria-current"] === "page").map(words)).toEqual(["Explore"]);
  });

  it("has a skip link first, one main landmark that holds the screen, and the toast once", async () => {
    const { page } = await draw({ screen: "play", shell: { toast: { id: 1, text: "95 bpm" } } });
    const first = named(page, "a")[0] as Tag;
    expect(words(first)).toBe("Skip to the screen");
    const mains = named(page, "main");
    expect(mains).toHaveLength(1);
    expect(named(mains[0] as Tag, "h1").map(words)).toEqual(["The screen"]);
    expect(all(page, (t) => t.attrs.class?.split(" ").includes("op-toast") === true)).toHaveLength(1);
    expect(words(page)).toContain("95 bpm");
  });

  it("draws the note after an add small, with Undo, and a message that only tells large, without (UX-12b)", async () => {
    const { page } = await draw({ screen: "library", shell: { toast: { id: 1, text: "Added Minor blues in B", undo: true } } });
    const note = all(page, (t) => t.attrs.class?.split(" ").includes("op-note") === true);
    expect(note).toHaveLength(1);
    expect(words(note[0] as Tag)).toContain("Added Minor blues in B");
    expect(named(note[0] as Tag, "button").map(words)).toEqual(["Undo"]);
    const told = await draw({ screen: "play", shell: { toast: { id: 2, text: "95 bpm" } } });
    expect(all(told.page, (t) => t.attrs.class?.split(" ").includes("op-note") === true)).toHaveLength(0);
    expect(named(told.page, "button").map(words)).not.toContain("Undo");
  });

  it("puts the navigation in a bar of its own at the bottom on Hand", async () => {
    const { page } = await draw({ layout: "hand" });
    expect(all(page, (t) => t.attrs["data-layout"] === "hand")).toHaveLength(1);
    const order = [page, ...all(page, () => true)];
    const at = (t: Tag | undefined): number => order.indexOf(t as Tag);
    const nav = named(page, "nav").find((n) => n.attrs["aria-label"] === "Main");
    expect(at(nav)).toBeGreaterThan(at(named(page, "main")[0]));
  });

  it("says in one quiet line when nothing can be kept, and says nothing otherwise", async () => {
    const quiet = await draw();
    expect(words(quiet.page)).not.toContain("will not be kept");
    const { page } = await draw({ shell: { storageNotice: "Changes will not be kept." } });
    expect(words(page)).toContain("Changes will not be kept.");
    expect(all(page, (t) => t.attrs.role === "alert")).toHaveLength(0);
  });
});

describe("Stage", () => {
  it("draws no navigation, context bar or Settings on Play, and leaves the heading, the main landmark and the toast", async () => {
    for (const layout of ["stand", "hand"] as const) {
      const { page } = await draw({ screen: "play", layout, stage: true, shell: { toast: { id: 1, text: "120 bpm" } } });
      expect(named(page, "nav")).toHaveLength(0);
      expect(named(page, "header")).toHaveLength(0);
      expect(named(page, "button").map(words)).not.toContain("Settings");
      expect(all(page, (t) => t.attrs.class?.split(" ").includes("shell-bottom") === true)).toHaveLength(0);
      expect(named(page, "main")).toHaveLength(1);
      expect(named(named(page, "main")[0] as Tag, "h1").map(words)).toEqual(["The screen"]);
      expect(all(page, (t) => t.attrs.class?.split(" ").includes("op-toast") === true)).toHaveLength(1);
    }
  });

  it("announces Stage to a screen reader in the status line, without a toast", async () => {
    const { page } = await draw({ screen: "play", stage: true, shell: { said: { id: 1, text: "Stand view on" } } });
    const box = all(page, (t) => t.attrs.class?.split(" ").includes("shell-news") === true)[0] as Tag;
    expect(box.attrs.role).toBe("status");
    expect(words(box)).toBe("Stand view on");
    expect(all(page, (t) => t.attrs.class?.split(" ").includes("op-toast") === true).map(words)).toEqual([""]);
  });

  it("may still show the sound line", async () => {
    const { page } = await draw({ screen: "play", stage: true, shell: { sound: "locked" } });
    expect(words(page)).toContain("Sound is off until you tap.");
  });

  it("hides nothing on another screen, or without Stage", async () => {
    expect(named((await draw({ screen: "explore", stage: true })).page, "nav")).toHaveLength(1);
    expect(named((await draw({ screen: "play", stage: false })).page, "nav")).toHaveLength(1);
  });
});

describe("the sound", () => {
  it("is one quiet line with a button that starts it, only while it is locked", async () => {
    const locked = (await draw({ shell: { sound: "locked" } })).page;
    expect(words(locked)).toContain("Sound is off until you tap.");
    expect(named(locked, "button").map(words)).toContain("Turn sound on");
    expect(all(locked, (t) => t.attrs.role === "alert")).toHaveLength(0);
    const ready = (await draw({ shell: { sound: "ready" } })).page;
    expect(words(ready)).not.toContain("Sound is off");
  });
});

describe("the top bar", () => {
  const bar = (page: Tag): Tag => named(page, "header")[0] as Tag;

  it("holds the four places and Settings, and nothing about key, tuning, lens or labels", async () => {
    const { page } = await draw({ screen: "explore", instrument: { words: "Drop D, capo 2", standard: false, labels: "note" } });
    const top = bar(page);
    // The wordmark is a link to the start page, ahead of the four places (UX-05a).
    expect(named(top, "a").map(words)).toEqual(["Guitar Tutor", "Explore", "Practice", "Play", "Library"]);
    expect(named(top, "button").map(words)).toEqual(["Settings"]);
    expect(words(top)).not.toMatch(/Key|Tuning|Capo|Labels|Lens/);
  });

  it("is the same row on every screen: the same places, the same Settings, the same classes", async () => {
    const shapes: string[] = [];
    for (const screen of ["explore", "practice", "play", "library"] as const) {
      const top = bar((await draw({ screen })).page);
      shapes.push(JSON.stringify([top.attrs.class, named(top, "a").map((a) => [words(a), a.attrs.href, a.attrs.class]), named(top, "button").map(words), named(top, "span").map(words)]));
    }
    expect(new Set(shapes).size).toBe(1);
  });

  it("marks the current place for a screen reader, on every screen", async () => {
    for (const screen of ["explore", "practice", "play", "library"] as const) {
      const { page } = await draw({ screen });
      const current = named(bar(page), "a").filter((a) => a.attrs["aria-current"] === "page").map((a) => a.attrs.href);
      expect(current).toEqual([`#/${screen}`]);
    }
  });

  it("puts the places in the bottom bar on Hand, in the same order, and the screen's name at the top", async () => {
    const { page } = await draw({ screen: "practice", layout: "hand" });
    expect(named(bar(page), "a")).toHaveLength(0);
    expect(words(bar(page))).toContain("Practice");
    const bottom = all(page, (t) => t.attrs.class?.split(" ").includes("shell-bottom") === true)[0] as Tag;
    expect(named(bottom, "a").map(words)).toEqual(["Explore", "Practice", "Play", "Library"]);
  });
});

describe("what is said quietly", () => {
  const says = (page: Tag): Tag[] => all(page, (t) => t.attrs.class?.split(" ").includes("shell-says") === true);

  const news = (page: Tag): Tag[] => all(page, (t) => t.attrs.class?.split(" ").includes("shell-news") === true);

  it("keeps a status container for what lasts, empty at first, and one of its own for passing news; the visible lines are plain text", async () => {
    const quiet = (await draw()).page;
    for (const region of [says(quiet), news(quiet)]) {
      expect(region).toHaveLength(1);
      expect(region[0]?.attrs.role).toBe("status");
      expect(words(region[0] as Tag)).toBe("");
    }
    const loud = (await draw({ shell: { sound: "locked", storageNotice: "Changes will not be kept." } })).page;
    // Shown at once as ordinary text; put into the region a moment later, so that a screen reader reads it once.
    expect(words(says(loud)[0] as Tag)).toBe("");
    expect(words(loud)).toContain("Sound is off until you tap.");
    expect(words(loud)).toContain("Changes will not be kept.");
    expect(named(loud, "button").map(words)).toContain("Turn sound on");
  });
});

describe("a page that is not there", () => {
  it("is a page of its own: a heading, a way to Play and the Library, and nothing of the harness", () => {
    const page = parse(renderToStaticMarkup(createElement(NotFound, { path: "#/nowhere" })));
    expect(named(page, "main")).toHaveLength(1);
    expect(named(page, "h1").map(words)).toEqual(["Page not found"]);
    expect(named(page, "a").map((a) => a.attrs.href)).toEqual(["#/play", "#/library"]);
    expect(words(page)).toContain("#/nowhere");
    expect(JSON.stringify(page)).not.toMatch(/harness|reference/i);
  });
});
