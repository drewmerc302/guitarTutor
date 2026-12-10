import { describe, expect, it } from "vitest";
import { loadSampleSet, type SampleManifest } from "../../src/audio/samples";
import { SAMPLE_RATE } from "../../src/audio/synth";
import { encodeWav } from "../../src/audio/wav";

/** A context with just enough of BaseAudioContext for the loader: buffers are plain records. */
function fakeContext(createBuffer?: () => never): BaseAudioContext {
  return {
    sampleRate: SAMPLE_RATE,
    createBuffer:
      createBuffer ??
      ((_channels: number, length: number, sampleRate: number) => ({
        length,
        sampleRate,
        duration: length / sampleRate,
        numberOfChannels: 1,
        copyToChannel: () => undefined,
      })),
  } as unknown as BaseAudioContext;
}

const wav = encodeWav(new Float32Array(64).fill(0.1), SAMPLE_RATE);

/** A fetch serving `manifest` and a tiny WAV for every file name in it. */
function serve(manifest: unknown): (url: string) => Promise<Response> {
  return (url) => {
    if (url.endsWith("manifest.json")) return Promise.resolve(new Response(JSON.stringify(manifest)));
    return Promise.resolve(new Response(wav));
  };
}

const manifestWith = (pluckMidi: number): SampleManifest => ({
  version: 1,
  sampleRate: SAMPLE_RATE,
  samples: [
    { file: "pluck-a.wav", kind: "pluck", midi: pluckMidi },
    { file: "click-accent.wav", kind: "click-accent" },
    { file: "click-normal.wav", kind: "click-normal" },
    { file: "kick.wav", kind: "kick" },
    { file: "snare.wav", kind: "snare" },
    { file: "hat.wav", kind: "hat" },
    { file: "dead.wav", kind: "dead" },
  ],
});

describe("loadSampleSet", () => {
  it("decodes a well-formed manifest and its files into the sample set", async () => {
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestWith(52)) });
    expect(set.source).toBe("samples");
    expect(set.plucks.map((p) => p.midi)).toEqual([52]);
  });

  it.each([1e9, -1, 128, 127.5, Number.NaN])("falls back to the synthesized set when a pluck's MIDI note is %s", async (midi) => {
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestWith(midi)) });
    expect(set.source).toBe("synth");
    expect(set.reason).toMatch(/midi/i);
  });

  it("accepts the whole MIDI range 0 to 127 for a pluck", async () => {
    for (const midi of [0, 127]) {
      const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestWith(midi)) });
      expect(set.source, `MIDI ${midi}`).toBe("samples");
    }
  });

  it("never rejects: when even the synthesized fallback cannot build buffers it resolves, with the reason", async () => {
    const broken = fakeContext(() => {
      throw new Error("no buffers on this context");
    });
    const set = await loadSampleSet(broken, { baseUrl: "/samples/", fetch: () => Promise.reject(new Error("offline")) });
    expect(set.source).toBe("synth");
    expect(set.reason).toMatch(/offline/);
  });
});
