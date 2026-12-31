import { describe, expect, it, vi } from "vitest";
import { DEFAULT_VOLUME, setVolume, volumeFrom, volumeGain } from "../../src/session/volume";

const made = vi.hoisted(() => ({ gain: undefined as number | undefined }));

vi.mock("../../src/audio", () => ({
  createSink: (_ctx: unknown, _set: unknown, opts: { gain: number }) => {
    made.gain = opts.gain;
    return { setGain: () => undefined, setBuffers: () => undefined, setClicks: () => undefined, setAmp: () => undefined, setBalance: () => undefined };
  },
  loadSampleSet: () => new Promise(() => undefined),
  synthClicks: () => undefined,
  synthSampleSet: () => ({}),
  unlockAudio: () => undefined,
}));

describe("volume", () => {
  it("is the square of the slider, and 90 is as loud as the sink's default of 0.8", () => {
    expect([volumeGain(0), volumeGain(50), volumeGain(100)]).toEqual([0, 0.25, 1]);
    expect(Math.abs(20 * Math.log10(volumeGain(DEFAULT_VOLUME) / 0.8))).toBeLessThan(0.15);
  });

  it("reads a kept value, and gives the default for one that makes no sense", () => {
    expect([volumeFrom("0"), volumeFrom("35"), volumeFrom("100")]).toEqual([0, 35, 100]);
    for (const bad of [null, "", " ", "-5", "101", "37", "1e2", "loud"]) expect(volumeFrom(bad)).toBe(DEFAULT_VOLUME);
  });

  it("is in the sink when the engine is made after it was set", async () => {
    vi.stubGlobal("AudioContext", class {});
    setVolume(40);
    const { getAudio } = await import("../../src/session/host/audioEngine");
    getAudio();
    expect(made.gain).toBeCloseTo(0.16);
    vi.unstubAllGlobals();
  });
});
