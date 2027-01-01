import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LicksPage } from "../../src/screens/practice/LicksPage";
import { TechniquePage } from "../../src/screens/practice/TechniquePage";
import { SessionProvider } from "../../src/session";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";
import { sessionRig } from "../session/rig";

const draw = (node: ComponentType, session: Parameters<typeof SessionProvider>[0]["session"]): Tag => parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(node))));
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const groups = (page: Tag): string[] => all(page, (t) => t.attrs["role"] === "radiogroup").map((g) => g.attrs["aria-label"] ?? "");
const title = (page: Tag): string => words(all(page, (t) => t.name === "h2")[0]!);

describe("the Licks page", () => {
  it("has the licks of a level with the one that is on, the choices, and one button that starts it", async () => {
    const page = draw(LicksPage, (await sessionRig()).session);
    expect(words(all(page, (t) => t.name === "h1")[0]!)).toBe("Licks");
    expect(title(page)).toBe("Bend and fall in A, 76 bpm");
    const cards = all(part(page, "licks")[0]!, (t) => t.name === "button");
    expect(cards.map((c) => c.attrs["aria-pressed"])).toEqual(["true", ...Array<string>(7).fill("false")]);
    expect(groups(page).sort()).toEqual(["After the guitar", "Key", "Level", "Names", "Play", "Where on the neck"]);
    for (const g of all(page, (t) => t.attrs["role"] === "radiogroup")) expect(all(g, (t) => t.attrs["aria-checked"] === "true"), g.attrs["aria-label"]).toHaveLength(1);
    expect(all(page, (t) => t.attrs["data-control"] === "go")).toHaveLength(1);
    expect(words(part(page, "neck-words")[0]!)).toMatch(/^The lick: string 3, fret 7;/);
    expect(part(page, "riff-tab")).toHaveLength(1);
  });

  it("has the parts of a solo, and no tab where the part is the player's", async () => {
    const { session } = await sessionRig();
    session.licks.commands.setPage("solo");
    session.licks.commands.toPart(1);
    const page = draw(LicksPage, session);
    expect(all(part(page, "parts")[0]!, (t) => t.name === "strong").map(words)).toEqual(["Bend and fall", "You", "Ask and answer", "You", "Through the blue note", "You"]);
    expect(words(page)).toContain("For bars 3 and 4:");
    expect(part(page, "riff-tab")).toHaveLength(0);
    expect(part(page, "your-part")).toHaveLength(1);
  });

  it("says whose turn it is, and why there is no sound", async () => {
    const { session } = await fakeSession({ state: { licks: { playing: "yes", turn: { who: "you", beats: 5 }, problem: "No sound today." } } });
    const page = draw(LicksPage, session);
    expect(words(part(page, "turn")[0]!)).toBe("Your turnPlay the same lick back.Listen in 5");
    expect(words(part(page, "why-held")[0]!)).toBe("No sound today.");
    // What there is to choose from is out of the way while it plays.
    expect(part(page, "licks")).toHaveLength(0);
  });
});

describe("the Technique page", () => {
  it("has the exercises by their kinds, the speed, and the strokes of the pick over the tab", async () => {
    const page = draw(TechniquePage, (await sessionRig()).session);
    expect(title(page)).toBe("One finger a fret, 70 bpm");
    expect(all(part(page, "exercises")[0]!, (t) => t.name === "button")).toHaveLength(12);
    expect(words(part(page, "speed")[0]!)).toContain("Clean so far: not yetAim for 110Clean: 4 fasterMessy: 8 slower");
    expect(all(part(page, "strokes")[0]!, (t) => t.attrs["data-stroke"] === "down")).toHaveLength(12);
    expect(part(page, "gauge")).toHaveLength(0);
  });

  it("has a gauge beside the neck for a bend, and the five exercises of a row", async () => {
    const { session } = await sessionRig();
    session.technique.commands.setExercise("bend-to-the-note");
    expect(words(part(draw(TechniquePage, session), "gauge")[0]!)).toContain("Listen to me");
    session.technique.commands.setPage("row");
    const page = draw(TechniquePage, session);
    expect(all(part(page, "row")[0]!, (t) => t.name === "button")).toHaveLength(5);
    expect(groups(page).sort()).toEqual(["Minutes", "On the neck", "Play", "Start at fret"]);
    expect(part(page, "speed")).toHaveLength(0);
  });
});
