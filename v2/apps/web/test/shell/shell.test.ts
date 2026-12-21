import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionProvider, type LayoutClass, type Screen, type ShellState } from "../../src/session";
import { Shell } from "../../src/shell";
import { all, parse, type Tag } from "../neck/support/markup";
import { fakeSession, type FakeSession } from "../session/fake";

const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const named = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);

interface Setup {
  screen?: Screen;
  layout?: LayoutClass;
  shell?: Partial<ShellState>;
  context?: Partial<ShellState["context"]>;
}

async function draw({ screen = "library", layout = "stand", shell = {}, context = {} }: Setup = {}): Promise<{ page: Tag; fake: FakeSession }> {
  const fake = await fakeSession();
  const base = fake.session.shell.getState();
  fake.set("shell", { screen, layout, ...shell, context: { ...base.context, ...context } });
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

  it("keeps a very long lens name whole", async () => {
    const long = "A very long name of a scale lens over a chord with many words in it, position 3, over Am7";
    const { page } = await draw({ context: { lensTitle: long } });
    expect(words(page)).toContain(long);
  });
});
