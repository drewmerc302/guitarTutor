import type { NeckVM } from "@gt/contracts";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { color } from "../../src/design";
import { LANDING_LINE, landingDash, NeckView, type NeckFollow } from "../../src/neck";
import { JamPage } from "../../src/screens/practice/JamPage";
import { SessionProvider } from "../../src/session";
import { all, parse, part, type Tag } from "../neck/support/markup";
import { fakeSession } from "../session/fake";
import { sessionRig } from "../session/rig";

const draw = (node: ComponentType, session: Parameters<typeof SessionProvider>[0]["session"]): Tag => parse(renderToStaticMarkup(createElement(SessionProvider, { session }, createElement(node))));
const words = (tag: Tag): string => tag.text + tag.children.map(words).join("");
const named = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.attrs["aria-label"] === name || (t.name === "button" && words(t) === name));

describe("the Jam page", () => {
  it("says what it plays, marks the chord of now and the next one, and has one button that starts it", async () => {
    const page = draw(JamPage, (await sessionRig()).session);
    expect(words(all(page, (t) => t.name === "h1")[0]!)).toBe("Jam");
    expect(words(all(page, (t) => t.name === "h2")[0]!)).toBe("Ballad in A minor, 73 bpm");
    const chords = all(part(page, "chords")[0]!, (t) => t.name === "button");
    expect(chords.map((c) => c.attrs["data-at"])).toEqual(["now", "next", undefined, undefined]);
    expect(chords.map((c) => c.attrs["aria-current"])).toEqual(["true", undefined, undefined, undefined]);
    expect(all(page, (t) => t.attrs["data-control"] === "go")).toHaveLength(1);
    expect(words(part(page, "neck-words")[0]!)).toMatch(/^Am: A, C, E\. Land on F at /);
  });

  it("has each choice as one group with one of them checked", async () => {
    const page = draw(JamPage, (await sessionRig()).session);
    const groups = all(page, (t) => t.attrs["role"] === "radiogroup");
    expect(groups.map((g) => g.attrs["aria-label"]).sort()).toEqual(["Chords", "Key", "Land on the next chord&#x27;s", "Minor or major", "Names", "Show", "Song or solos", "Style", "Where on the neck"]);
    for (const g of groups) expect(all(g, (t) => t.attrs["aria-checked"] === "true"), g.attrs["aria-label"]).toHaveLength(1);
  });

  it("has the twelve bars of a blues, with the one of now and the next one marked", async () => {
    const { session } = await sessionRig();
    session.jam.commands.setStyle("shuffle");
    const page = draw(JamPage, session);
    expect(words(all(page, (t) => t.name === "h2")[0]!)).toBe("Blues shuffle in A minor, 92 bpm");
    const chords = all(part(page, "chords")[0]!, (t) => t.name === "button");
    expect(chords).toHaveLength(12);
    expect(chords.map((c) => c.attrs["data-at"]).slice(0, 6)).toEqual(["now", undefined, undefined, undefined, "next", undefined]);
  });

  it("says whose turn it is where solos are traded, and nothing of turns in a whole song", async () => {
    const { session } = await sessionRig();
    expect(part(draw(JamPage, session), "turn")).toHaveLength(0);
    session.jam.commands.setSolos(true);
    expect(words(part(draw(JamPage, session), "turn")[0]!)).toBe("ListenThe ring on the neck is the note that sounds.Your turn in 16");
    session.jam.commands.toRound(1);
    expect(words(part(draw(JamPage, session), "turn")[0]!)).toBe("Your turnAnswer with a solo of your own.Listen in 16");
  });

  it("names the scale of a bridge before it comes", async () => {
    const { session } = await sessionRig();
    session.jam.commands.toRound(5);
    expect(part(draw(JamPage, session), "soon")).toHaveLength(0);
    session.jam.commands.toChord(2);
    expect(words(part(draw(JamPage, session), "soon")[0]!)).toBe("Next: D minor pentatonic");
  });

  it("says why there is no sound, and where a tuning has no boxes keeps the chords", async () => {
    const { session } = await fakeSession({ state: { jam: { problem: "No sound today.", neck: null, boxes: 0, box: 0 } } });
    const page = draw(JamPage, session);
    expect(words(part(page, "why-held")[0]!)).toBe("No sound today.");
    expect(part(page, "no-box")).toHaveLength(1);
    expect(named(page, "Where on the neck")).toHaveLength(0);
    expect(all(part(page, "chords")[0]!, (t) => t.name === "button")).toHaveLength(4);
  });
});

describe("where to land, on the neck", () => {
  const neckOf = async (): Promise<NeckVM> => (await sessionRig()).session.jam.getState().neck!.neck;
  const drawn = (neck: NeckVM, follow: NeckFollow): Tag =>
    parse(renderToStaticMarkup(createElement(NeckView, { neck, markers: [], strings: neck.stringLines, size: { width: 1000, height: 300 }, title: "test", mode: "explore", openGround: false, follow })));

  it("is dashed, with a line over it that the page closes", async () => {
    const neck = await neckOf();
    const tag = drawn(neck, { quiet: new Set(), dots: [{ x: 0.5, y: 0.5 }], landings: [{ at: { x: 0.2, y: 0 }, label: "F", held: false }, { at: { x: 0.4, y: 0 }, label: "A", held: true }], moves: [{ from: { x: 0.1, y: 0 }, to: { x: 0.2, y: 0 } }] });
    const [free, held] = part(tag, "landing");
    const dashed = (t: Tag): Tag[] => t.children.filter((c) => c.attrs["stroke-dasharray"] === "7 5");
    expect(dashed(free!)).toHaveLength(1);
    expect(dashed(held!)).toHaveLength(1);
    expect(words(free!)).toBe("F");
    // Round a note of now there is only the ring, outside the note's own name.
    expect(words(held!)).toBe("");
    expect(Number(dashed(held!)[0]!.attrs["r"])).toBeGreaterThan(Number(dashed(free!)[0]!.attrs["r"]));
    for (const line of part(tag, LANDING_LINE)) expect(line.attrs).toMatchObject({ "stroke-dasharray": "0 100", stroke: color.go });
    expect(part(tag, "landing-step")).toHaveLength(1);
  });

  it("closes from nothing to all of it, and no further", () => {
    expect([-20, 0, 50, 100, 130].map(landingDash)).toEqual(["0 100", "0 100", "50 100", "100 100", "100 100"]);
  });
});
