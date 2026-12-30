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
    // With a capo the same notes are that much nearer to it.
    const [g] = shapesFor({ ...GUITAR, capo: 2 }, ["G5"].flatMap((n) => chordOf(n) ?? []), FIRST_SHAPES);
    expect([...(g?.options[g.pick]?.frets ?? [])].reverse()).toEqual([1, 3, 3, null, null, null]);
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
    // A preset takes its place, and the page for songs gives it back.
    must(r.session.practice.commands.setStrumProgression("twelve-bar-blues"));
    expect(r.session.practice.getState()).toMatchObject({ topic: "progressions", songs: [{ id, title: "Paper Boats", artist: "Nobody" }] });
    r.session.practice.commands.openTopic("songs");
    expect(r.session.practice.getState().strumming.progression?.song).toMatchObject({ id });

    // Put away, it leaves the preset that was practiced before in its own tempo; and it comes back in the song's.
    const { practice } = r.session;
    practice.commands.openTopic("progressions");
    const own = practice.getState().tempo;
    must(practice.commands.setStrumProgression("twelve-bar-blues"));
    must(practice.commands.start("strumming"));
    practice.commands.stop();
    practice.commands.openTopic("songs");
    // What a drill is set to is kept a moment after each change.
    await Promise.resolve();
    practice.commands.setTempo(own + 31);
    await Promise.resolve();
    practice.commands.openTopic("progressions");
    expect(practice.getState().strumming.progression).toMatchObject({ presetId: "twelve-bar-blues", song: null });
    expect(practice.getState().tempo).toBe(own);
    must(await r.session.library.commands.openItem(id));
    expect(practice.getState().tempo).toBe(own + 31);

    const again = await sessionRig({ storage: r.storage });
    must(again.session.practice.commands.setStrumProgression("twelve-bar-blues"));
    must(again.session.practice.commands.start("strumming"));
    again.session.practice.commands.stop();
    must(await again.session.library.commands.openItem(id));
    expect(again.session.practice.getState().strumming.progression?.song).toMatchObject({ id, title: "Paper Boats" });
    // Deleted from under the page, it leaves the progression in its own tempo too.
    again.session.practice.commands.setTempo(own + 47);
    await Promise.resolve();
    must(await again.session.library.commands.deleteItem(id));
    expect(again.session.practice.getState().strumming.progression?.song).toBeNull();
    expect(again.session.practice.getState().tempo).toBe(own);
  });
});
