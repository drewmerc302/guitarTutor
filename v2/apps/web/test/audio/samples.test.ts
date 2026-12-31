import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DRUM_KIT_PIECE, KIT_PIECES, drumGain, drumTakes, nearestSampleMidi, type SampleManifest, type SampleSet } from "../../src/audio/samples";
import { PLUCK_SAMPLE_MIDIS } from "../../src/audio/synth";

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../public/samples/manifest.json", import.meta.url)), "utf8"),
) as SampleManifest;

const notesOf = (kind: "guitar" | "bass", sound?: string): number[] =>
  manifest.samples
    .filter((s) => s.kind === kind && (sound === undefined || s.sound === sound))
    .map((s) => s.midi as number)
    .sort((a, b) => a - b);

const electric = notesOf("guitar", "gretsch");
const nylon = notesOf("guitar", "nylon");
const bass = notesOf("bass");

describe("nearestSampleMidi", () => {
  it("works on any list of samples, unsorted, and breaks a tie toward the lower sample", () => {
    expect(nearestSampleMidi(50, [60, 40])).toEqual({ sampleMidi: 40, shift: 10 });
    expect(nearestSampleMidi(52, [60, 40])).toEqual({ sampleMidi: 60, shift: -8 });
    expect(nearestSampleMidi(61.5, [60, 64])).toEqual({ sampleMidi: 60, shift: 1.5 });
    expect(nearestSampleMidi(10, [60, 40])).toEqual({ sampleMidi: 40, shift: -30 });
  });

  it("returns the note itself, unshifted, when there are no samples", () => {
    expect(nearestSampleMidi(64, [])).toEqual({ sampleMidi: 64, shift: 0 });
  });

  it("has the Gretsch every three semitones, from the low E string to the 21st fret", () => {
    expect([...new Set(electric)]).toEqual([40, 43, 46, 49, 52, 55, 58, 61, 64, 67, 70, 73, 76, 79, 82, 85]);
  });

  it("plays every note of the neck from a recording within a semitone of it, the last three frets and strings tuned low from a little farther", () => {
    for (let midi = 36; midi <= 88; midi++) {
      const { sampleMidi, shift } = nearestSampleMidi(midi, electric);
      expect(shift).toBe(midi - sampleMidi);
      expect(Math.abs(shift), `MIDI ${midi}`).toBeLessThanOrEqual(midi < 39 ? 4 : midi > 86 ? 3 : 1);
    }
  });

  it("has two or three takes of each note picked hard, and two picked softly", () => {
    for (const midi of new Set(electric)) {
      const takes = (layer: string): number => manifest.samples.filter((s) => s.sound === "gretsch" && s.midi === midi && s.layer === layer).length;
      expect([2, 3], `hard, MIDI ${midi}`).toContain(takes("loud"));
      expect(takes("soft"), `soft, MIDI ${midi}`).toBe(2);
    }
  });

  it("thins the nylon set to a sample every 2 to 3 semitones, every note from G1 (31) to D6 (86) within 2 of one", () => {
    expect(nylon[0]).toBe(31);
    expect(nylon[nylon.length - 1]).toBe(84);
    for (let i = 1; i < nylon.length; i++) {
      const gap = (nylon[i] as number) - (nylon[i - 1] as number);
      expect(gap, `after ${nylon[i - 1]}`).toBeGreaterThanOrEqual(1);
      expect(gap, `after ${nylon[i - 1]}`).toBeLessThanOrEqual(3);
    }
    expect(nylon.length).toBeLessThanOrEqual(24);
    for (let midi = 31; midi <= 86; midi++) {
      expect(Math.abs(nearestSampleMidi(midi, nylon).shift), `MIDI ${midi}`).toBeLessThanOrEqual(2);
    }
  });

  it("plays every bass root the backing uses (E1 to Eb2, MIDI 28 to 39) from its own recorded note", () => {
    for (let midi = 28; midi <= 39; midi++) expect(nearestSampleMidi(midi, bass), `MIDI ${midi}`).toEqual({ sampleMidi: midi, shift: 0 });
  });

  it("still serves the synthesized fallback's pluck notes", () => {
    for (let midi = 28; midi <= 88; midi++) expect(Math.abs(nearestSampleMidi(midi, PLUCK_SAMPLE_MIDIS).shift)).toBeLessThanOrEqual(3);
  });
});

describe("the drum kit", () => {
  it("maps each engine drum piece to a recorded kit piece", () => {
    expect(DRUM_KIT_PIECE).toEqual({ kick: "kick", snare: "snare", hat: "hat-closed" });
    for (const piece of Object.values(DRUM_KIT_PIECE)) expect(KIT_PIECES).toContain(piece);
  });

  it("has every kit piece in the manifest, with one to three hard takes each and softer ones of the three the engine plays", () => {
    for (const piece of KIT_PIECES) {
      const takes = manifest.samples.filter((s) => s.kind === "drum" && s.piece === piece && s.layer === undefined);
      expect(takes.length, piece).toBeGreaterThanOrEqual(1);
      expect(takes.length, piece).toBeLessThanOrEqual(3);
    }
    const layers = (piece: string) => manifest.samples.filter((s) => s.piece === piece && s.layer !== undefined).map((s) => s.layer);
    expect(layers("kick")).toEqual(["medium", "medium"]);
    for (const piece of ["snare", "hat-closed"]) expect(layers(piece)).toEqual(["medium", "medium", "soft", "soft", "soft"]);
    expect([...KIT_PIECES].sort()).toEqual(["crash", "hat-closed", "hat-open", "kick", "ride", "snare", "tom-high", "tom-low"]);
  });

  it("goes round the takes that were hit as hard, and round the hard ones where there are no others", () => {
    const [hard, medium, soft] = [[{}], [{}], [{}]] as unknown as [AudioBuffer[], AudioBuffer[], AudioBuffer[]];
    const set = { kit: { snare: hard, kick: hard, crash: hard }, kitLayers: { snare: { medium, soft }, kick: { medium } } } as unknown as SampleSet;
    expect(drumTakes(set, "snare", 0.93)).toEqual({ layer: "loud", takes: hard });
    expect(drumTakes(set, "snare", 0.7).takes).toBe(medium);
    expect(drumTakes(set, "snare", 0.25).takes).toBe(soft);
    expect(drumTakes(set, "kick", 0.2).takes).toBe(medium);
    expect(drumTakes(set, "crash", 0.2).takes).toBe(hard);
    expect(drumTakes({ ...set, kitLayers: undefined } as unknown as SampleSet, "snare", 0.25).takes).toBe(hard);
    expect(drumTakes(set, "ride", 1).takes).toEqual([]);
  });

  it("scales a hit's gain by its velocity, clamped to 0 to 1", () => {
    expect(drumGain(1)).toBe(1);
    expect(drumGain(0.5)).toBe(0.5);
    expect(drumGain(0.75)).toBe(0.75);
    expect(drumGain(0)).toBe(0);
    expect(drumGain(5)).toBe(1);
    expect(drumGain(-1)).toBe(0);
    expect(drumGain(Number.NaN)).toBe(0);
  });
});
