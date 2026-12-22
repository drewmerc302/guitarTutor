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
  context?: Partial<ShellState["context"]>;
  stage?: boolean;
}

async function draw({ screen = "library", layout = "stand", shell = {}, context = {}, stage = false }: Setup = {}): Promise<{ page: Tag; fake: FakeSession }> {
  const fake = await fakeSession();
  const base = fake.session.shell.getState();
  fake.set("shell", { screen, layout, ...shell, context: { ...base.context, ...context } });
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
      ["Play", "#/play"],
      ["Explore", "#/explore"],
      ["Practice", "#/practice"],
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

describe("the context bar", () => {
  it("shows key, tuning with capo, lens and labels, and each of the first, second and last is a button of its own", async () => {
    const { page, fake } = await draw({ context: { lensTitle: "B minor pentatonic, position 1", labels: "note" } });
    const buttons = named(page, "button").map(words);
    expect(buttons).toContain(`Key${fake.session.shell.getState().context.vm.keyLabel}`);
    expect(buttons.some((b) => b.startsWith("Tuning") && b.includes("Standard (EADGBE)"))).toBe(true);
    expect(buttons).toContain("LabelsNote names");
    expect(words(page)).toContain("B minor pentatonic, position 1");
    expect(buttons.some((b) => b.includes("B minor pentatonic"))).toBe(false);
  });

  it("says when Play has the song's own tuning, and that it is not the player's to change here", async () => {
    const base = (await fakeSession()).session.shell.getState().context;
    const { page } = await draw({
      screen: "play",
      context: { instrumentLocked: true, vm: { ...base.vm, tuningLabel: "Drop D", capo: 2, instrumentSource: "track" } },
    });
    const text = words(page);
    expect(text).toContain("From the song");
    expect(text).toContain("Drop D, capo 2");
    expect(named(page, "button").map(words).some((b) => b.startsWith("Tuning"))).toBe(false);
  });

  it("leaves the lens out on Play, which has its own, and keeps it elsewhere", async () => {
    const lensTitle = "B minor pentatonic, box 1";
    expect(words((await draw({ screen: "play", context: { lensTitle } })).page)).not.toContain(lensTitle);
    expect(words((await draw({ screen: "explore", context: { lensTitle } })).page)).toContain(lensTitle);
  });

  it("says a song's own tuning once, in the words on show, and not again in a name of another wording", async () => {
    const base = (await fakeSession()).session.shell.getState().context;
    const { page } = await draw({
      screen: "play",
      context: {
        instrumentLocked: true,
        vm: { ...base.vm, tuningLabel: "Drop D", capo: 2, instrumentSource: "track" },
        own: { ...base.vm, tuningLabel: "Standard (EADGBE)", capo: 0 },
        ownSame: false,
      },
    });
    expect(all(page, (t) => (t.attrs["aria-label"] ?? "").includes("From the song"))).toHaveLength(0);
    const text = words(page);
    expect(text.split("From the song")).toHaveLength(2);
    expect(text.split("Drop D, capo 2")).toHaveLength(2);
    expect(text).toContain("Yours after: Standard (EADGBE)");
  });

  it("says nothing about yours when the song's strings and capo are the same as yours", async () => {
    const base = (await fakeSession()).session.shell.getState().context;
    const { page } = await draw({
      screen: "play",
      context: { instrumentLocked: true, vm: { ...base.vm, tuningLabel: "Standard (EADGBE)", instrumentSource: "track" }, ownSame: true },
    });
    const text = words(page);
    expect(text).toContain("From the song");
    expect(text).not.toMatch(/yours/i);
  });

  it("keeps a very long lens name whole", async () => {
    const long = "A very long name of a scale lens over a chord with many words in it, position 3, over Am7";
    const { page } = await draw({ context: { lensTitle: long } });
    expect(words(page)).toContain(long);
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
