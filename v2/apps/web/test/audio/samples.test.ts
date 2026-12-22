import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DRUM_KIT_PIECE, KIT_PIECES, drumGain, nearestSampleMidi, type SampleManifest } from "../../src/audio/samples";
import { PLUCK_SAMPLE_MIDIS } from "../../src/audio/synth";

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../public/samples/manifest.json", import.meta.url)), "utf8"),
) as SampleManifest;

const notesOf = (kind: "guitar" | "bass", sound?: string): number[] =>
  manifest.samples
    .filter((s) => s.kind === kind && (sound === undefined || s.sound === sound))
    .map((s) => s.midi as number)
    .sort((a, b) => a - b);

const electric = notesOf("guitar", "electric");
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

  it("has every pitch of the full clean electric set", () => {
    expect(electric).toEqual([36, 40, 41, 45, 48, 50, 52, 55, 59, 61, 64, 67, 71, 72, 74, 77, 80, 82, 85]);
  });

  it("picks the recorded electric guitar sample and the shift for a few notes", () => {
    expect(nearestSampleMidi(40, electric)).toEqual({ sampleMidi: 40, shift: 0 }); // low E
    expect(nearestSampleMidi(43, electric)).toEqual({ sampleMidi: 41, shift: 2 }); // G2: 41 and 45 tie, the lower wins
    expect(nearestSampleMidi(57, electric)).toEqual({ sampleMidi: 55, shift: 2 }); // A3: 55 and 59 tie
    expect(nearestSampleMidi(62, electric)).toEqual({ sampleMidi: 61, shift: 1 }); // D4
    expect(nearestSampleMidi(69, electric)).toEqual({ sampleMidi: 67, shift: 2 }); // A4: 67 and 71 tie
    expect(nearestSampleMidi(76, electric)).toEqual({ sampleMidi: 77, shift: -1 }); // E5
    expect(nearestSampleMidi(88, electric)).toEqual({ sampleMidi: 85, shift: 3 }); // E6, 24th fret, above the set
    expect(nearestSampleMidi(28, electric)).toEqual({ sampleMidi: 36, shift: -8 }); // below the set: its lowest sample
  });

  it("keeps every guitar note from C2 (36) to D6 (86) within 2 semitones of an electric sample, and E6 (88) within 3", () => {
    for (let midi = 36; midi <= 88; midi++) {
      const { sampleMidi, shift } = nearestSampleMidi(midi, electric);
      expect(electric).toContain(sampleMidi);
      expect(shift).toBe(midi - sampleMidi);
      expect(Math.abs(shift), `MIDI ${midi}`).toBeLessThanOrEqual(midi <= 86 ? 2 : 3);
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

  it("has every kit piece in the manifest, with one or two takes each", () => {
    for (const piece of KIT_PIECES) {
      const takes = manifest.samples.filter((s) => s.kind === "drum" && s.piece === piece);
      expect(takes.length, piece).toBeGreaterThanOrEqual(1);
      expect(takes.length, piece).toBeLessThanOrEqual(2);
    }
    expect([...KIT_PIECES].sort()).toEqual(["crash", "hat-closed", "hat-open", "kick", "ride", "snare", "tom-high", "tom-low"]);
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
