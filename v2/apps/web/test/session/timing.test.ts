import type { ChordSheet } from "@gt/pdftab";
import { describe, expect, it } from "vitest";
import { counted, timingIn, timingOf, withTaps } from "../../src/session/timing";
import { must, sessionRig, textFile } from "./rig";

/** The times of taps on chords that last these beats, each early or late by up to 40 ms in a fixed order. */
const LATE = [12, -35, 28, -8, 40, -22, 5, 31, -40, 17];
const taps = (bpm: number, beats: readonly number[], at = 5000): number[] => {
  let t = at;
  return [t, ...beats.map((n) => (t += (n * 60_000) / bpm))].map((x, i) => x + (LATE[i % LATE.length] ?? 0));
};

describe("the lengths of chords from taps", () => {
  it("finds the tempo and the whole beats under a hand that is early and late", () => {
    const beats = [4, 4, 2, 2, 4, 4, 2, 2, 8, 4, 4, 4, 2, 2, 4, 16];
    for (const bpm of [76.4, 92, 120]) {
      const made = timingOf(taps(bpm, beats), 4);
      expect(made?.beats).toEqual(beats);
      expect(Math.abs((made?.bpm ?? 0) - bpm)).toBeLessThan(0.3);
    }
  });

  it("says nothing of a tempo from too few taps, but takes one more for a recording it knows", () => {
    expect(timingOf(taps(90, [4, 4, 4]), 4)).toBeNull();
    expect(timingOf(taps(90, [2]), 4, 90)?.beats).toEqual([2]);
  });

  it("keeps the other lengths and the tempo when a part is tapped again", () => {
    const was = { bpm: 90, beats: [4, 4, 4, 4, 2, 2] };
    expect(withTaps(was, 6, 2, taps(90, [2, 6]), 4)).toEqual({ bpm: 90, beats: [4, 4, 2, 6, 2, 2] });
  });

  it("counts in beats twice as fast and back, and refuses what makes no sense in storage", () => {
    const timing = { bpm: 70, beats: [4, 2, 1] };
    const fast = counted(timing, 2);
    expect(fast).toEqual({ bpm: 140, beats: [8, 4, 2] });
    expect(fast && counted(fast, 0.5)).toEqual(timing);
    for (const bad of [null, { bpm: 70 }, { bpm: 0, beats: [1, 1, 1] }, { bpm: 70, beats: [4, 4] }, { bpm: 70, beats: [4, -1, 4] }, { bpm: 70, beats: [0, 0, 0] }]) expect(timingIn(bad, 3)).toBeUndefined();
  });
});

const SHEET: ChordSheet = {
  title: "Paper Boats",
  artist: "Nobody",
  capo: 0,
  sections: [{ name: "Verse 1", lines: [{ words: "Paper boats are sailing by", chords: ["G", "D", "Em", "C", "G", "D"].map((name, i) => ({ name, at: i * 4 })) }] }],
};
const PDF = textFile("Nobody - Paper Boats - chords.pdf", new TextEncoder().encode("%PDF-1.7\n% stands in for a PDF: the reader is faked\n"));

describe("tapping a song in Practice", () => {
  it("follows the taps, keeps the lengths with the song at the end of the last chord, and plays them", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve({ ok: true as const, sheet: SHEET }) });
    must(await r.session.library.commands.importFile(PDF));
    const { id = "" } = (await r.session.library.commands.acceptImport("open")) as { id?: string };
    const { commands, getState } = r.session.practice;
    const now = () => getState().strumming.progression;
    must(commands.startTapping(0));
    expect(now()?.tapping).toEqual({ at: null, next: 0 });
    const times = taps(100, [4, 2, 2, 4, 6, 4]);
    for (const t of times.slice(0, 2)) commands.tapChord(t);
    // A key that bounces is one tap, and a wrong tap is taken back.
    commands.tapChord((times[1] ?? 0) + 20);
    expect(now()?.tapping).toEqual({ at: 1, next: 2 });
    commands.tapChord((times[1] ?? 0) + 300);
    commands.undoTap();
    for (const t of times.slice(2, -1)) commands.tapChord(t);
    expect(now()?.tapping).toEqual({ at: 5, next: null });
    commands.tapChord(times.at(-1));
    expect(now()?.tapping).toBeNull();
    // 22 beats: the last chord fills its bar.
    expect(now()?.chords.map((c) => c.beats)).toEqual([4, 2, 2, 4, 6, 6]);
    expect(now()?.song?.bpm).toBe(100);
    expect(getState().tempo).toBe(100);
    // The sixth chord begins in the middle of a bar: it is heard at once all the same.
    must(commands.startProgressionAt(5));
    expect(getState().playing).toBe("strumming");
    const heard = r.sink.handedOver().filter((h) => h.event.voice !== "click").map((h) => h.start);
    expect(Math.min(...heard) - r.world.now()).toBeLessThan(0.3);
    expect(Math.min(...heard) - r.world.now()).toBeGreaterThanOrEqual(0);
    commands.stop();

    const again = await sessionRig({ storage: r.storage });
    must(await again.session.library.commands.openItem(id));
    expect(again.session.practice.getState().strumming.progression?.chords.map((c) => c.beats)).toEqual([4, 2, 2, 4, 6, 6]);
  });

  it("keeps what was tapped when it is stopped half way, a bar for the rest, and nothing of two taps", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve({ ok: true as const, sheet: SHEET }) });
    must(await r.session.library.commands.importFile(PDF));
    must(await r.session.library.commands.acceptImport("open"));
    const { commands, getState } = r.session.practice;
    must(commands.startTapping(0));
    for (const t of taps(100, [2])) commands.tapChord(t);
    expect(commands.finishTapping()).toMatchObject({ ok: false, reason: "few-taps" });
    expect(getState().strumming.progression?.song?.bpm).toBeNull();
    must(commands.startTapping(0));
    for (const t of taps(100, [2, 2, 4, 4])) commands.tapChord(t);
    must(commands.start("strumming"));
    expect(getState().strumming.progression?.chords.map((c) => c.beats)).toEqual([2, 2, 4, 4, 4, 4]);
  });

  it("is tapped from wherever the player goes, keeps its tempo when the page is left, and an Undo gives both back", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve({ ok: true as const, sheet: SHEET }) });
    must(await r.session.library.commands.importFile(PDF));
    must(await r.session.library.commands.acceptImport("open"));
    const { commands, getState } = r.session.practice;
    const now = () => getState().strumming.progression;
    must(commands.startTapping(3));
    must(commands.goToChord(0));
    expect(now()?.tapping).toEqual({ at: null, next: 0 });
    const before = getState().tempo;
    for (const t of taps(97, [4, 4, 4, 4])) commands.tapChord(t);
    commands.openTopic("chords");
    commands.openTopic("songs");
    expect(now()?.song?.bpm).toBe(97);
    expect(getState().tempo).toBe(97);
    must(await r.session.shell.commands.undoToast());
    expect(now()?.song?.bpm).toBeNull();
    expect(getState().tempo).toBe(before);
  });

  it("leaves the shapes and the chords of the player's own progression alone", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve({ ok: true as const, sheet: SHEET }) });
    must(await r.session.library.commands.importFile(PDF));
    const { id = "" } = await r.session.library.commands.acceptImport("quiet");
    const { commands, getState } = r.session.practice;
    const now = () => getState().strumming.progression;
    commands.openOwnProgression();
    for (const name of ["G", "C"]) must(commands.addProgressionChord(name));
    commands.nextProgressionShape(0);
    expect(now()?.boxes[0]?.shape?.at).toBe(2);
    commands.clearProgression();
    must(await r.session.library.commands.openItem(id));
    must(commands.goToChord(3));
    // The Undo of the cleared chords is still there, and the song keeps its place.
    must(await r.session.shell.commands.undoToast());
    expect(now()?.startAt).toBe(3);
    must(commands.setProgressionShapes({ as: "triads" }));
    commands.openOwnProgression();
    expect(now()?.boxes.map((b) => [b.name, b.shape?.at])).toEqual([["G", 2], ["C", 1]]);
  });
});
