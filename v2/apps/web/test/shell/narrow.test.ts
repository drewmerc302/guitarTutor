import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionProvider, type LayoutClass, type ShellState } from "../../src/session";
import { Shell } from "../../src/shell";
import { all, parse, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";

const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const named = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);

async function draw(layout: LayoutClass, shell: Partial<ShellState> = {}): Promise<Tag> {
  const fake = await fakeSession();
  fake.set("shell", { screen: "play", layout, ...shell });
  const markup = renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, createElement(Shell, null, createElement("h1", null, "The screen"))));
  return parse(markup);
}

describe("a narrow window (CX-07)", () => {
  it("shows one calm screen: a heading and one line, with the app behind it hidden and inert, not unmounted", async () => {
    const page = await draw("narrow");
    const visible = all(page, (t) => t.attrs["data-part"] === "narrow-screen");
    expect(visible).toHaveLength(1);
    expect(named(visible[0] as Tag, "h1").map(words)).toEqual(["Turn your phone sideways"]);
    expect(named(visible[0] as Tag, "p").map(words).join(" ")).toMatch(/turn your phone sideways, or make the window wider/i);
    expect(named(visible[0] as Tag, "button")).toHaveLength(0);
    // The app is still there, so that what the player was doing is kept; nothing of it can be reached.
    const kept = all(page, (t) => t.attrs["data-part"] === "app-kept");
    expect(kept).toHaveLength(1);
    expect(kept[0]?.attrs["hidden"]).toBeDefined();
    expect(kept[0]?.attrs["inert"]).toBeDefined();
    expect(words(kept[0] as Tag)).toContain("The screen");
    expect(named(kept[0] as Tag, "nav")).toHaveLength(1);
  });

  it("leaves the layout of a window that is wide enough as it was", async () => {
    const page = await draw("stand");
    expect(named(page, "h1").map(words)).toEqual(["The screen"]);
    expect(named(page, "nav")).toHaveLength(1);
  });
});

describe("a short window's notice (CX-08)", () => {
  it("is a note with a Got it button under the bar, and says nothing more", async () => {
    const page = await draw("hand-landscape", { shortNotice: true });
    const note = all(page, (t) => t.attrs["data-part"] === "short-notice");
    expect(note).toHaveLength(1);
    expect(words(note[0] as Tag)).toContain("Best viewed on a tablet or computer. Everything works here too.");
    expect(named(note[0] as Tag, "button").map(words)).toEqual(["Got it"]);
    // Not a dialog: it takes no focus and blocks nothing.
    expect(note[0]?.attrs["aria-modal"]).toBeUndefined();
    expect(all(page, (t) => t.attrs.role === "dialog")).toHaveLength(0);
  });

  it("is not there once it is dismissed, or on a window tall enough", async () => {
    expect(all(await draw("hand-landscape", { shortNotice: false }), (t) => t.attrs["data-part"] === "short-notice")).toHaveLength(0);
  });
});
