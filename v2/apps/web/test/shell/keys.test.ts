import { describe, expect, it } from "vitest";
import type { KeyBinding, KeyPress } from "../../src/session";
import { behindSheet, keyGroups, wantsKeyList } from "../../src/shell/keys";

const bind = (action: KeyBinding["action"], keyLabel: string, label: string, screens: KeyBinding["screens"]): KeyBinding => ({ action, keys: [keyLabel], keyLabel, label, screens });

const press = (key: string, more: Partial<KeyPress> = {}): KeyPress => ({ key, repeat: false, modified: false, focus: "none", ...more });

describe("the key list", () => {
  it("makes one block for each set of screens, with the keys first and what they do beside them", () => {
    const groups = keyGroups([
      bind("toggle-play", "Space", "Play or pause.", ["play"]),
      bind("loop-bar", "L", "Loop this bar.", ["play"]),
      bind("faster", "Up", "Faster.", ["play", "practice"]),
    ]);
    expect(groups).toEqual([
      {
        title: "On Play",
        rows: [
          { keys: "Space", what: "Play or pause." },
          { keys: "L", what: "Loop this bar." },
        ],
      },
      { title: "On Play and Practice", rows: [{ keys: "Up", what: "Faster." }] },
    ]);
  });

  it("names three or four screens as a list, and all four as every screen", () => {
    expect(keyGroups([bind("faster", "Up", "Faster.", ["play", "explore", "practice"])])[0]?.title).toBe("On Play, Explore and Practice");
    expect(keyGroups([bind("faster", "Up", "Faster.", ["play", "explore", "practice", "library"])])[0]?.title).toBe("On every screen");
  });
});

describe("the question mark", () => {
  it("asks for the list, once and only when nothing else owns the key", () => {
    expect(wantsKeyList(press("?"))).toBe(true);
    expect(wantsKeyList(press("?", { repeat: true }))).toBe(false);
    expect(wantsKeyList(press("?", { modified: true }))).toBe(false);
    expect(wantsKeyList(press("?", { focus: "text" }))).toBe(false);
    expect(wantsKeyList(press("?", { focus: "control" }))).toBe(true);
    expect(wantsKeyList(press("/"))).toBe(false);
  });

  it("is not asked for while the letter and arrow keys are off", () => {
    expect(wantsKeyList({ ...press("?"), letters: false })).toBe(false);
    expect(wantsKeyList({ ...press("?"), letters: true })).toBe(true);
  });
});

describe("behind a sheet", () => {
  it("is true while the page has a sheet open", () => {
    const page = (open: boolean): Pick<Document, "querySelector"> => ({ querySelector: (q: string) => (open && q.includes("dialog") ? ({} as Element) : null) }) as Pick<Document, "querySelector">;
    expect(behindSheet(page(true))).toBe(true);
    expect(behindSheet(page(false))).toBe(false);
  });
});
