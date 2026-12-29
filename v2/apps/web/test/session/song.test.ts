import { describe, expect, it } from "vitest";
import type { Instrument } from "@gt/contracts";
import type { ChordSheet } from "@gt/pdftab";
import { sheetOf } from "../../src/import/sheet";
import { FIRST_SHAPES, shapesFor } from "../../src/session/shapes";
import { songChords, songState } from "../../src/session/song";
import { chordOf } from "../../src/session/music";
import { must, sessionRig, textFile } from "./rig";

const GUITAR: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

/** Made-up words under made-up chords. */
const SHEET: ChordSheet = {
  title: "Paper Boats",
  artist: "Nobody",
  capo: 2,
  sections: [
    { name: "Intro", lines: [{ words: "", chords: [{ name: "G5", at: 0 }, { name: "D/F#", at: 0 }] }] },
    { name: "Verse 1", lines: [{ words: "Paper boats are sailing", chords: [{ name: "G", at: 6 }, { name: "C6sus2", at: 16 }] }, { words: "Nobody waves", chords: [] }] },
    { name: "Chorus", lines: [{ words: "Row", chords: [{ name: "D", at: 0 }, { name: "G", at: 3 }] }] },
  ],
};
const PDF = textFile("Nobody - Paper Boats - chords.pdf", new TextEncoder().encode("%PDF-1.7\n% stands in for a PDF: the reader is faked\n"));
const readPdf = () => Promise.resolve({ ok: true as const, sheet: SHEET });

describe("a song from a chord sheet", () => {
  it("cuts each line where a chord stands, and counts the chords through the song", () => {
    const { sections } = songState({ id: "a", title: "Paper Boats", artist: null, sheet: SHEET, timing: null });
    expect(sections.map((s) => [s.name, s.from, s.to])).toEqual([["Intro", 0, 2], ["Verse 1", 2, 4], ["Chorus", 4, 6]]);
    expect(sections[1]?.lines[0]?.pieces).toEqual([
      { text: "Paper ", chord: null },
      { text: "boats are ", chord: 2 },
      { text: "sailing", chord: 3 },
    ]);
    expect(sections[1]?.lines[1]).toMatchObject({ from: 4, to: 4, pieces: [{ text: "Nobody waves", chord: null }] });
  });

  it("plays the nearest chord for a name the app does not know, and says which", () => {
    const { chords, key } = songChords(SHEET, GUITAR);
    expect(chords.map((c) => [c.name, c.instead])).toEqual([["G5", null], ["D/F#", null], ["G", null], ["C6sus2", "C6"], ["D", null], ["G", null]]);
    expect(key).toMatchObject({ tonic: { letter: "G" }, mode: "ionian" });
  });

  it("holds a power chord on the low strings", () => {
    const chords = ["G5", "C5", "E5"].flatMap((n) => chordOf(n) ?? []);
    const frets = shapesFor(GUITAR, chords, FIRST_SHAPES).map((v) => [...(v.options[v.pick]?.frets ?? [])].reverse());
    expect(frets).toEqual([[3, 5, 5, null, null, null], [null, 3, 5, 5, null, null], [0, 2, 2, null, null, null]]);
  });

  it("is refused where what the worker or the storage hands over is no sheet", () => {
    expect(sheetOf(SHEET)).toEqual(SHEET);
    for (const bad of [null, {}, { ...SHEET, sections: [] }, { ...SHEET, title: 3 }, { ...SHEET, sections: [{ name: "Intro", lines: [{ words: "", chords: [{ name: "<b>", at: 0 }] }] }] }]) expect(sheetOf(bad)).toBeUndefined();
  });

  it("is kept in the Library without a track, opens in Practice, and is back after a restart", async () => {
    const r = await sessionRig({ readPdf });
    must(await r.session.library.commands.importFile(PDF));
    const added = await r.session.library.commands.acceptImport("open");
    must(added);
    const id = added.id ?? "";
    expect(r.session.library.getState().rows).toMatchObject([{ title: "Paper Boats", source: "Chord sheet", sheet: true }]);
    const { strumming, drill } = r.session.practice.getState();
    expect(drill).toMatchObject({ kind: "strumming", title: "Paper Boats", problem: null });
    expect(strumming.progression).toMatchObject({ presetId: `song:${id}`, song: { id, artist: "Nobody", capo: 2 }, error: null });
    expect(strumming.progression?.chords.map((c) => c.name)).toEqual(["G5", "D/F#", "G", "C6sus2", "D", "G"]);
    must(r.session.practice.commands.startProgressionAt(4));
    expect(r.session.practice.getState().strumming.progression?.startAt).toBe(4);
    r.session.practice.commands.stop();
    // A preset takes its place and gives it back.
    must(r.session.practice.commands.setStrumProgression("twelve-bar-blues"));
    expect(r.session.practice.getState().strumming.progression?.song).toBeNull();
    must(r.session.practice.commands.setStrumProgression(`song:${id}`));

    const again = await sessionRig({ storage: r.storage });
    must(await again.session.library.commands.openItem(id));
    expect(again.session.practice.getState().strumming.progression?.song).toMatchObject({ id, title: "Paper Boats" });
    must(await again.session.library.commands.deleteItem(id));
    expect(again.session.practice.getState().strumming.progression?.song).toBeNull();
  });
});
