import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Settings } from "../../src/shell/Settings";
import { Shell } from "../../src/shell";
import { SessionProvider, type LayoutClass, type Screen, type ShellState } from "../../src/session";
import { all, parse, type Tag } from "../neck/support/markup";
import { fakeSession, type FakeSession } from "../session/fake";
import { BLUES, importFixture, must, sessionRig } from "../session/rig";

/**
 * The shell round the start page and the restored screens (UX-05a, UX-07b), and the phone strip that names the open
 * piece (UX-12m).
 */
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const named = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);
const withClass = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.attrs.class?.split(" ").includes(name) === true);

interface Setup {
  route?: Screen | "start";
  screen?: Screen;
  layout?: LayoutClass;
  shell?: Partial<ShellState>;
  /** A title for the open piece. */
  title?: string;
}

async function draw({ route, screen = "library", layout = "stand", shell = {}, title }: Setup = {}): Promise<{ page: Tag; fake: FakeSession }> {
  let from;
  if (title !== undefined) {
    const rig = await sessionRig();
    must(await rig.session.library.commands.openItem(await importFixture(rig, BLUES)));
    from = rig.session;
  }
  const fake = await fakeSession(from === undefined ? {} : { from });
  fake.set("shell", { screen, layout, ...shell });
  if (title !== undefined) {
    const now = fake.session.play.getState().nowPlaying;
    if (now !== null) fake.set("play", { nowPlaying: { ...now, title } });
  }
  const child = createElement("h1", null, "The screen");
  const markup = renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, createElement(Shell, { route, children: child })));
  return { page: parse(markup), fake };
}

describe("the wordmark", () => {
  it("is a link to the start page, beside the places and not one of them", async () => {
    const { page } = await draw({ screen: "explore" });
    const top = named(page, "header")[0] as Tag;
    const mark = named(top, "a").filter((a) => words(a) === "Guitar Tutor");
    expect(mark).toHaveLength(1);
    expect(mark[0]?.attrs.href).toBe("#/start");
    const nav = named(top, "nav")[0] as Tag;
    expect(named(nav, "a").map(words)).toEqual(["Explore", "Practice", "Play", "Library"]);
    expect(named(nav, "a").filter((a) => a.attrs["aria-current"] === "page").map(words)).toEqual(["Explore"]);
  });

  it("is not on the phone strip, which holds the name of the screen and Settings", async () => {
    const { page } = await draw({ layout: "hand", screen: "explore" });
    const top = named(page, "header")[0] as Tag;
    expect(named(top, "a")).toHaveLength(0);
    expect(withClass(top, "shell-title").map(words)).toEqual(["Explore"]);
  });
});

describe("the start page's frame", () => {
  it("marks no place as the current one, on a desk and on a phone", async () => {
    for (const layout of ["stand", "hand"] as const) {
      const { page } = await draw({ route: "start", screen: "explore", layout });
      const nav = named(page, "nav").filter((n) => n.attrs["aria-label"] === "Main");
      expect(nav, layout).toHaveLength(1);
      expect(named(nav[0] as Tag, "a").map(words), layout).toEqual(["Explore", "Practice", "Play", "Library"]);
      // The places are none of them current; on a desk the wordmark is, because the page is the start page (a11y 8).
      const current = all(page, (t) => t.attrs["aria-current"] !== undefined);
      expect(current.map((t) => words(t)), layout).toEqual(layout === "stand" ? ["Guitar Tutor"] : []);
      expect(named(nav[0] as Tag, "a").filter((a) => a.attrs["aria-current"] !== undefined), layout).toEqual([]);
    }
  });

  it("does not mark the wordmark as current on a screen", async () => {
    const { page } = await draw({ screen: "explore" });
    expect(withClass(named(page, "header")[0] as Tag, "shell-wordmark")[0]?.attrs["aria-current"]).toBeUndefined();
  });

  it("names the app, not a screen, on the phone strip", async () => {
    const { page } = await draw({ route: "start", layout: "hand" });
    expect(withClass(named(page, "header")[0] as Tag, "shell-title").map(words)).toEqual(["Guitar Tutor"]);
  });
});

describe("the phone strip names the open piece (UX-12m)", () => {
  it("shows the title of the piece open in Play instead of the word Play", async () => {
    const { page } = await draw({ layout: "hand", screen: "play", title: "Minor blues in B" });
    const top = named(page, "header")[0] as Tag;
    expect(withClass(top, "shell-title").map(words)).toEqual(["Minor blues in B"]);
  });

  it("still says Play with nothing open, and the screen's own name on the other screens", async () => {
    expect(withClass((await draw({ layout: "hand", screen: "play" })).page, "shell-title").map(words)).toEqual(["Play"]);
    expect(withClass((await draw({ layout: "hand", screen: "practice", title: "Minor blues in B" })).page, "shell-title").map(words)).toEqual(["Practice"]);
  });

  it("keeps a long title whole in the markup, cut only by the style, and a title with markup in it as plain text", async () => {
    const long = "A very long title for a piece of music that goes on and on and on and on and on and on, part two";
    const { page } = await draw({ layout: "hand", screen: "play", title: long });
    expect(withClass(named(page, "header")[0] as Tag, "shell-title").map(words)).toEqual([long]);
    const hostile = await draw({ layout: "hand", screen: "play", title: "<b>x</b>" });
    expect(all(hostile.page, (t) => t.name === "b")).toHaveLength(0);
  });

  it("does not take the place of the wordmark on a desk", async () => {
    const { page } = await draw({ layout: "stand", screen: "play", title: "Minor blues in B" });
    expect(withClass(named(page, "header")[0] as Tag, "shell-wordmark").map(words)).toEqual(["Guitar Tutor"]);
  });
});

describe("the line about what was restored (UX-07b)", () => {
  const restored = { screen: "play", text: "Back where you left off: Minor blues in B, bar 9." } as const;

  it("is one line with Start over and a way to dismiss it, in the notes under the bar", async () => {
    const { page } = await draw({ screen: "play", shell: { restored } });
    const line = withClass(page, "shell-restored");
    expect(line).toHaveLength(1);
    expect(words(line[0] as Tag)).toContain(restored.text);
    expect(named(line[0] as Tag, "button").map(words)).toEqual(["Start over", "Got it"]);
  });

  it("is not there when nothing was restored", async () => {
    const { page } = await draw({ screen: "play" });
    expect(withClass(page, "shell-restored")).toHaveLength(0);
  });

  it("is not shown over another screen than the one it is about, or in Stage", async () => {
    expect(withClass((await draw({ screen: "explore", shell: { restored } })).page, "shell-restored")).toHaveLength(0);
  });
});

describe("Settings", () => {
  const settings = async (demoHere: boolean): Promise<{ page: Tag; fake: FakeSession }> => {
    const fake = await fakeSession({ state: { library: { demo: { id: "demo", here: demoHere } } } });
    const markup = renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, createElement(Settings)));
    return { page: parse(markup), fake };
  };

  it("offers to bring back the demo piece once it was deleted, and says it is there while it is", async () => {
    const gone = (await settings(false)).page;
    const bring = named(gone, "button").filter((b) => words(b) === "Bring back the demo piece");
    expect(bring).toHaveLength(1);
    expect(bring[0]?.attrs.disabled).toBeUndefined();
    const here = (await settings(true)).page;
    const same = named(here, "button").filter((b) => words(b) === "Bring back the demo piece");
    expect(same).toHaveLength(1);
    expect(same[0]?.attrs["aria-disabled"]).toBe("true");
    expect(words(here)).toContain("The demo piece is in your Library.");
  });

  it("ties the disabled Bring back button to its reason, which is on the page (a11y 7)", async () => {
    const here = (await settings(true)).page;
    const bring = named(here, "button").filter((b) => words(b) === "Bring back the demo piece")[0] as Tag;
    const id = bring.attrs["aria-describedby"];
    expect(id).toBeTruthy();
    const reason = all(here, (t) => t.attrs.id === id);
    expect(reason).toHaveLength(1);
    expect(words(reason[0] as Tag)).toBe("The demo piece is in your Library.");
  });

  it("says that where you left off is kept on this device only", async () => {
    const text = words((await settings(true)).page);
    expect(text).toContain("Where you left off is kept on this device only. A saved copy does not carry it to another.");
  });
});
