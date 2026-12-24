import { describe, expect, it } from "vitest";
import * as pkg from "../src/index.js";

const chordNumerals = (pkg as unknown as { chordNumerals: (timeline: unknown, key: unknown) => { startTick: number; numeral: string }[] }).chordNumerals;
const note = (letter: string, accidental = 0) => ({ letter, accidental });
const span = (startTick: number, letter: string, quality: string, accidental = 0) => ({ startTick, endTick: startTick + 3840, chord: { root: note(letter, accidental), quality }, source: "file" });
const key = { tonic: note("C"), mode: "ionian" };
const timeline = { chords: [span(0, "C", "maj"), span(3840, "A", "m"), span(7680, "B", "maj", -1), span(11520, "G", "7")], bars: [], events: [] };

describe("hidden", () => {
  it("gives each span its start and its numeral", () => {
    const found = chordNumerals(timeline, key);
    expect(found.map((n) => n.startTick)).toEqual([0, 3840, 7680, 11520]);
    expect(found.map((n) => n.numeral.replace("♭", "b"))).toEqual(["I", "vi", "bVII", "V7"]);
  });
  it("gives nothing for no chords", () => {
    expect(chordNumerals({ ...timeline, chords: [] }, key)).toEqual([]);
  });
});
