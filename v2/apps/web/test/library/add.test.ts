import type { ImportReport } from "@gt/contracts";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { LibraryScreen } from "../../src/screens/library";
import { howToAdd, needsConfirm } from "../../src/screens/library/addFlow";
import { ImportPanel } from "../../src/screens/library/ImportPanel";
import { all, type Tag } from "../neck/support/markup";
import { MIXED_TRACKS } from "../play/support/tracks";
import { BLUES, fixtureFile, must, sessionRig, textFile } from "../session/rig";
import { buttons, byName, draw, listed, nameOf, row } from "./support/draw";

const screen = createElement(LibraryScreen);
const savedPage = createElement(LibraryScreen, { shelf: "saved" });
const noop = (): void => undefined;

/** Rows and adding a file (UX-10a). */
describe("a row", () => {
  const rows = [
    row(1, { title: "Minor blues in B", artist: null }),
    row(2, { kind: "progression", title: "Am F C G", artist: null, source: "Progression" }),
    row(3, { kind: "exercise", title: "Pentatonic climb", artist: null, source: "Exercise" }),
    row(4, { kind: "lens", title: "Morning box", artist: null, source: "Saved view" }),
  ];

  /** The items of both pages: the songs, and what was saved. */
  const itemsOf = async (listedRows: typeof rows): Promise<Tag[]> => {
    const pages = await Promise.all([screen, savedPage].map((node) => draw(node, { state: { library: listed(listedRows) } })));
    return pages.flatMap(({ tag }) => byName(tag, "ul").filter((u) => ["Your songs", "Saved practice"].includes(u.attrs["aria-label"] ?? "")).flatMap((u) => byName(u, "li")));
  };

  it("starts with the verb that says where it goes: Play, Practice, Practice, Open", async () => {
    const items = await itemsOf(rows);
    expect(items.map((li) => nameOf(byName(li, "button")[0] as Tag).split(" ")[0])).toEqual(["Play", "Practice", "Practice", "Open"]);
  });

  it("has two controls and no more: the verb and More; the title is text", async () => {
    const items = await itemsOf(rows);
    for (const li of items) {
      expect(byName(li, "button").map((b) => nameOf(b).split(" ")[0])).toEqual([expect.stringMatching(/^(Play|Practice|Open)$/) as unknown, "More"]);
      expect(all(li, (t) => t.name === "a" || t.attrs.role === "link" || t.attrs.tabindex === "0")).toHaveLength(0);
    }
  });

  it("tells how it went on one line under the title, and what it is and when it was played after it", async () => {
    const { tag, text } = await draw(screen, { state: { library: listed([row(1, { title: "Minor blues in B", artist: null, bestBpm: 95, lastPlayed: "2026-12-20" })]) } });
    const under = all(tag, (t) => t.attrs.class === "lib-line-under");
    expect(under).toHaveLength(1);
    expect(text).toMatch(/Played up to.*95.*bpm.*Animated tab.*Guitar Pro.*Played 2026-12-20/);
  });
});

describe("the page", () => {
  it("has one Add a file, and a quiet dashed strip for dropping, with items and without", async () => {
    const full = await draw(screen, { state: { library: listed([row(1)]) } });
    expect(buttons(full.tag).filter((n) => /add a file|choose a file/i.test(n))).toEqual(["Add a file"]);
    expect(all(full.tag, (t) => t.attrs.class === "lib-strip")).toHaveLength(1);
    const empty = await draw(screen, { state: { library: listed([]) } });
    expect(buttons(empty.tag).filter((n) => /add a file|choose a file/i.test(n))).toEqual(["Add a file"]);
    expect(all(empty.tag, (t) => t.attrs.class === "lib-empty")).toHaveLength(1);
  });
});

describe("the add flow", () => {
  const report = (severities: readonly string[]): ImportReport => ({ issues: severities.map((severity) => ({ severity })) }) as unknown as ImportReport;

  it("confirms only what has a warning; notes are not warnings", () => {
    expect(needsConfirm(report([]))).toBe(false);
    expect(needsConfirm(report(["info", "info"]))).toBe(false);
    expect(needsConfirm(report(["info", "warning"]))).toBe(true);
  });

  it("always confirms a PDF, even when the reader has no warning: it is a reading of a drawing, and the page should be checked", () => {
    const pdf = (...severities: string[]): ImportReport => ({ format: "pdf", tracks: [{}], issues: severities.map((severity) => ({ severity })) }) as unknown as ImportReport;
    expect(needsConfirm(pdf())).toBe(true);
    expect(needsConfirm(pdf("info"))).toBe(true);
    expect(needsConfirm(pdf("warn"))).toBe(true);
    expect(needsConfirm({ format: "gp5", issues: [] } as unknown as ImportReport)).toBe(false);
    // A chord sheet has no track, and no notes to check.
    expect(needsConfirm({ format: "pdf", tracks: [], issues: [] } as unknown as ImportReport)).toBe(false);
  });

  it("confirms one file on its own that has more than one track to play, with nothing to warn about, and never one of several (UX-13a)", () => {
    const track = (isPercussion: boolean, noteCount: number): unknown => ({ isPercussion, noteCount });
    const two = { format: "gp5", issues: [], tracks: [track(false, 10), track(false, 20), track(true, 5)] } as unknown as ImportReport;
    expect(needsConfirm(two, true)).toBe(true);
    expect(needsConfirm(two, false)).toBe(false);
    expect(needsConfirm(two)).toBe(false);
    // Percussion and a track with no notes are not something to play.
    const one = { format: "gp5", issues: [], tracks: [track(false, 10), track(false, 0), track(true, 5)] } as unknown as ImportReport;
    expect(needsConfirm(one, true)).toBe(false);
  });

  it("lists the tracks in the confirm panel with their notes, the one without notes last and not to be chosen (UX-13a)", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(textFile("mixed.atex", MIXED_TRACKS.text)));
    const props = { size: null, waiting: 0, onCancelRest: noop, onFiles: noop, place: null };
    const { tag, text } = await draw(createElement(ImportPanel, props), { from: rig.session });
    const radios = all(tag, (t) => t.name === "input" && t.attrs.type === "radio");
    expect(radios).toHaveLength(4);
    expect(text).toMatch(/Lead Vocal, 6 strings.*Bass, 4 strings.*Guitar, 6 strings.*Rhythm, 6 strings.*Click, 6 strings.*No notes/);
    expect(text).toMatch(/\d+ notes/);
    const none = all(tag, (t) => t.attrs["data-no-notes"] !== undefined);
    expect(none).toHaveLength(1);
  });

  it("opens one file on its own and adds files that came together without opening any", () => {
    expect(howToAdd(true)).toBe("open");
    expect(howToAdd(false)).toBe("quiet");
  });

  it("names the confirm panel's main button for what it does: Add and play for one file, Add to your songs for one of several", async () => {
    const rig = await sessionRig();
    must(await rig.session.library.commands.importFile(fixtureFile(BLUES)));
    const props = { size: null, waiting: 0, onCancelRest: noop, onFiles: noop };
    const alone = await draw(createElement(ImportPanel, { ...props, place: null }), { from: rig.session });
    expect(buttons(alone.tag)).toEqual(["Add and play", "Cancel"]);
    const among = await draw(createElement(ImportPanel, { ...props, place: "File 1 of 3", waiting: 2 }), { from: rig.session });
    expect(buttons(among.tag)).toEqual(["Add to your songs", "Cancel", "Cancel the other 2"]);
  });
});
