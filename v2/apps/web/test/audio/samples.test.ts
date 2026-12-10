import { describe, expect, it } from "vitest";
import { nearestSampleMidi } from "../../src/audio/samples";
import { PLUCK_SAMPLE_MIDIS } from "../../src/audio/synth";

describe("nearestSampleMidi", () => {
  it("covers MIDI 28 to 88 with no note more than 3 semitones from its sample", () => {
    for (let midi = 28; midi <= 88; midi++) {
      const { sampleMidi, shift } = nearestSampleMidi(midi);
      expect(PLUCK_SAMPLE_MIDIS).toContain(sampleMidi);
      expect(shift).toBe(midi - sampleMidi);
      expect(Math.abs(shift), `MIDI ${midi}`).toBeLessThanOrEqual(3);
    }
  });

  it("picks the nearest sample: no other sample is closer", () => {
    for (let midi = 20; midi <= 100; midi++) {
      const { sampleMidi } = nearestSampleMidi(midi);
      const best = Math.min(...PLUCK_SAMPLE_MIDIS.map((s) => Math.abs(midi - s)));
      expect(Math.abs(midi - sampleMidi), `MIDI ${midi}`).toBe(best);
    }
  });

  it("works on any list of samples, unsorted, and breaks a tie toward the lower sample", () => {
    expect(nearestSampleMidi(50, [60, 40])).toEqual({ sampleMidi: 40, shift: 10 });
    expect(nearestSampleMidi(52, [60, 40])).toEqual({ sampleMidi: 60, shift: -8 });
    expect(nearestSampleMidi(61.4, [60, 64])).toEqual({ sampleMidi: 60, shift: 1.4 });
    expect(nearestSampleMidi(10, [60, 40])).toEqual({ sampleMidi: 40, shift: -30 });
  });

  it("spaces the sample notes so the worst shift is about 3 semitones", () => {
    const sorted = [...PLUCK_SAMPLE_MIDIS].sort((a, b) => a - b);
    expect(sorted[0]).toBeLessThanOrEqual(31);
    expect(sorted[sorted.length - 1]).toBeGreaterThanOrEqual(85);
    for (let i = 1; i < sorted.length; i++) {
      expect((sorted[i] as number) - (sorted[i - 1] as number)).toBeLessThanOrEqual(6);
    }
  });
});
