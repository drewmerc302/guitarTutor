import { describe, expect, it } from "vitest";
import { BAR_CHORDS, lessonChord, OPEN_CHORDS } from "../../src/session/basics";
import { FIRST_SONGS, firstSongs, WARM_UP } from "../../src/session/firstSongs";
import { sessionRig } from "./rig";


describe("first lessons", () => {
  it("show each chord in the shape that is taught, in the same few frets", async () => {
    const { session } = await sessionRig();
    const { explore } = session.lessons();
    for (const chord of [...OPEN_CHORDS, ...BAR_CHORDS]) {
      explore.commands.setLens({ type: "chord", ...lessonChord(chord) });
      const index = [...OPEN_CHORDS, ...BAR_CHORDS].filter((c) => c.chord === chord.chord).indexOf(chord);
      explore.commands.pickVoicing(index);
      const { voicings, voicingIndex, markers, neck } = explore.getState();
      const shape = voicings[voicingIndex];
      const frets = markers.filter((m) => m.fret > 0).map((m) => `${String(m.string)}/${String(m.fret)}/${m.label}`);
      const wanted = [...chord.frets].flatMap((f, i) => (f === "x" || f === "0" ? [] : [`${String(6 - i)}/${f}/${chord.fingers[i] ?? ""}`]));
      expect(shape?.strings, chord.label).toBe(6);
      expect(frets.sort(), chord.label).toEqual(wanted.sort());
      expect(neck.frets, chord.label).toEqual({ loFret: 0, hiFret: 5 });
    }
  });

  it("run each scale from the fifth fret of the thickest string, a note a beat, with a finger on every note", async () => {
    const { session } = await sessionRig();
    const { explore, practice } = session.lessons();
    for (const [scale, mode] of [["minor-pentatonic", "aeolian"], ["ionian", "ionian"], ["aeolian", "aeolian"]] as const) {
      explore.commands.setKey({ letter: "A", accidental: 0 }, mode);
      explore.commands.setLens({ type: "scale", scale });
      const { markers, neck } = explore.getState();
      expect(practice.getState().drill.problem, scale).toBeNull();
      expect(neck.frets).toEqual({ loFret: 3, hiFret: 9 });
      expect(Math.min(...markers.map((m) => m.fret)), scale).toBeGreaterThanOrEqual(4);
      expect(Math.max(...markers.map((m) => m.fret)), scale).toBeLessThanOrEqual(8);
      expect(markers.map((m) => m.label).join(""), scale).toMatch(/^[1-4]+$/);
      const notes = practice.frame.get()?.ribbon.bars.flatMap((b) => b.columns) ?? [];
      expect(notes[0]?.frets, scale).toMatchObject([{ string: 6, text: "5" }]);
      expect((notes[1]?.tick ?? 0) - (notes[0]?.tick ?? 0), scale).toBe(960);
    }
  });

  it("leave the full pages as they were", async () => {
    const { session, world } = await sessionRig();
    session.enterScreen("practice");
    const before = { title: session.practice.getState().drill.title, tempo: session.practice.getState().tempo };
    session.turnTo("lessons");
    const { practice, explore } = session.lessons();
    explore.commands.setLens({ type: "chord", root: { letter: "E", accidental: 0 }, quality: "m" });
    practice.commands.setTempo(55);
    expect(practice.commands.start("scale")).toEqual({ ok: true });
    world.advance(500);
    session.turnTo("practice");
    expect(practice.getState().playing).toBeNull();
    expect({ title: session.practice.getState().drill.title, tempo: session.practice.getState().tempo }).toEqual(before);
  });

  it("have songs with the chords that are taught, a bar each, and none of them in the Library", async () => {
    const { session } = await sessionRig();
    const { practice } = session.lessons();
    const taught = OPEN_CHORDS.map((c) => c.chord);
    for (const song of firstSongs) expect(song.chords.every((c) => taught.includes(c)), song.title).toBe(true);
    expect(firstSongs.map((s) => s.chords.length)).toEqual([2, 2, 2, 3, 3, 4, 4]);
    for (const { id, title } of FIRST_SONGS) {
      expect(session.openFirstSong(id), title).toEqual({ ok: true });
      const { strumming, drill } = practice.getState();
      expect(drill.problem, title).toBeNull();
      expect(strumming.progression.song?.title).toBe(title);
    }
    expect(firstSongs[0]?.id).toBe(WARM_UP);
    // Every line of a song has words, and 4 chords, or 5 or 6 where the tune holds a note.
    for (const { id, sheet } of FIRST_SONGS) if (id !== WARM_UP) for (const line of sheet.sections.flatMap((x) => x.lines)) {
      expect(line.words.trim(), id).not.toBe("");
      expect([4, 5, 6], `${id}: ${line.words}`).toContain(line.chords.length);
    }
    expect(session.library.getState().rows).toEqual([]);
  });
});

