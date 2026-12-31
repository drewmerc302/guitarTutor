/** Which songs get a mark in the list, and which files have a rhythm that is broken. */

import type { ImportIssue, ImportReport, ImportTrackSummary } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { BROKEN_RHYTHM, isBroken, isDoubtful, mayBeBroken, trackIssues } from "../../src/session/doubts";
import type { SongItem } from "../../src/session/storage/types";
import { must, sessionRig, textFile } from "./rig";

const FULL = { sequence: 1, timing: 1, articulation: 1 };
const track = (id: string): ImportTrackSummary => ({ id, name: id, strings: 6, tuning: [64, 59, 55, 50, 45, 40], capo: 0, isPercussion: false, noteCount: 9, confidence: FULL });
const odd = (bar: number, on = "a"): ImportIssue => ({ severity: "warn", code: "bar-underfilled", where: { track: on, bar }, message: "" });
const full = (bar: number, filled: number, on = "a"): ImportIssue => ({ severity: "error", code: "bar-overfilled", where: { track: on, bar }, message: `bar ${String(bar + 1)}: beats fill ${String(filled)} of 3840 ticks` });
const report = (issues: ImportIssue[], tracks = ["a"], format: ImportReport["format"] = "gp5"): ImportReport => ({ format, tracks: tracks.map(track), defaultTrackId: "a", confidence: FULL, issues });

/** A tab whose bars hold this many quarter notes each. */
const tab = (...quarters: number[]): string =>
  ['\\title "Row Them Home"', "\\tempo 100", '\\track "Guitar"', "\\staff {tabs}", "\\tuning (E4 B3 G3 D3 A2 E2)", quarters.map((n) => Array.from({ length: n }, (_, i) => `${String(5 + (i % 4))}.3.4`).join(" ")).join(" | ")].join("\n");

describe("the mark of a song in the list", () => {
  it("is for five bars or more of the track that is played, however much is found in each", () => {
    const four = [0, 1, 2, 3].map((b) => odd(b));
    expect(isDoubtful(report([...four, ...four]), "a")).toBe(false);
    expect(isDoubtful(report([...four, odd(4)]), "a")).toBe(true);
    // Nor is what another track has, or what is only a note.
    expect(isDoubtful(report([...four, odd(4, "b"), { ...odd(5), severity: "info" }], ["a", "b"]), "a")).toBe(false);
    // What the PDF reader says of a bar names no track.
    expect(isDoubtful(report([...four, { severity: "warn", code: "bar-underfilled", where: { bar: 9 }, message: "PDF: x" }], ["a"], "pdf"), "a")).toBe(true);
    expect(trackIssues(report([odd(0), odd(1, "b")], ["a", "b"]), "b")).toHaveLength(1);
  });
});

describe("the count of the import notes in the player", () => {
  it("is of the track that is played: the notes list no other", async () => {
    const r = await sessionRig();
    const two = `${tab(4, 4)}\n\\track "Second"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n${tab(5, 4).split("\n").at(-1) ?? ""}`;
    must(await r.session.library.commands.importFile(textFile("two.atex", two)));
    must(await r.session.library.commands.acceptImport("open"));
    const { commands, getState } = r.session.play;
    expect(getState()).toMatchObject({ warningCount: 0 });
    must(await commands.chooseTrack(getState().tracks.find((t) => !t.selected)?.id ?? ""));
    expect(getState()).toMatchObject({ warningCount: 1 });
  });
});

describe("a broken rhythm", () => {
  it("is half of the bars or more, each more than one and a half times full", () => {
    expect(isBroken(report([full(0, 15360), full(1, 7680)]), "a", 4)).toBe(true);
    expect(isBroken(report([full(0, 15360), full(1, 7680)]), "a", 5)).toBe(false);
    // A slip of the pen, however many bars have it.
    expect(isBroken(report([full(0, 3900), full(1, 5760)]), "a", 2)).toBe(false);
  });

  it("is not that of a file with another track to play that is whole, nor of a PDF", () => {
    expect(isBroken(report([full(0, 15360)], ["a", "b"]), "a", 1)).toBe(false);
    expect(isBroken(report([full(0, 15360), full(0, 15360, "b")], ["a", "b"]), "a", 1)).toBe(true);
    expect(mayBeBroken(report([full(0, 15360)], ["a"], "pdf"), "a")).toBe(false);
  });

  it("is refused when the file is added, in words, and a file with one bar that is too full is not", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.library;
    expect(await commands.importFile(textFile("lick.atex", tab(30, 4)))).toMatchObject({ ok: false, reason: "corrupt-file", message: BROKEN_RHYTHM });
    expect(getState().importing.vm).toMatchObject({ status: "failed", failure: "corrupt-file" });
    must(await commands.importFile(textFile("song.atex", tab(8, 4, 4))));
    must(await commands.acceptImport("quiet"));
    expect(getState().rows.find((x) => x.title === "Row Them Home")).toMatchObject({ warning: false });
  });

  it("is found in a song added before such files were refused, and goes with one Undo", async () => {
    const r = await sessionRig();
    // Added with one bar of three too full, then stored as it was then: without the count of its bars.
    must(await r.session.library.commands.importFile(textFile("song.atex", tab(8, 4, 4))));
    const added = await r.session.library.commands.acceptImport("quiet");
    must(added);
    await r.session.flush();
    const stored = (await r.storage.loadItems()).find((x) => (x as SongItem).entry?.id === added.id) as SongItem;
    expect(stored.bars).toBe(3);
    const before: SongItem = { ...stored };
    delete before.bars;
    await r.storage.putItem({ ...before, report: { ...before.report, issues: [0, 1].map((b) => full(b, 15360, before.entry.trackId ?? "")) } });

    const next = await sessionRig({ storage: r.storage, subjects: r.subjects });
    const { commands, getState } = next.session.library;
    const row = () => getState().rows.find((x) => x.id === added.id);
    await next.session.flush();
    expect(row()).toMatchObject({ broken: true, warning: true });
    must(await commands.deleteItems([added.id ?? ""]));
    expect(row()).toBeUndefined();
    must(await commands.restoreItem(added.id ?? ""));
    expect(row()).toMatchObject({ broken: true });
  });
});
