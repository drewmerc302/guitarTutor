import { describe, expect, it } from "vitest";
import { loadSampleSet, type SampleEntry, type SampleManifest } from "../../src/audio/samples";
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

/** A fetch serving `manifest` and a tiny WAV for every file name in it; `fetched` records every URL asked for. */
function serve(manifest: unknown, fetched: string[] = []): (url: string) => Promise<Response> {
  return (url) => {
    fetched.push(url);
    if (url.endsWith("manifest.json")) return Promise.resolve(new Response(JSON.stringify(manifest)));
    return Promise.resolve(new Response(wav));
  };
}

const base: SampleEntry[] = [
  { file: "guitar-gretsch-52.wav", kind: "guitar", sound: "gretsch", midi: 52 },
  { file: "guitar-gretsch-64.wav", kind: "guitar", sound: "gretsch", midi: 64 },
  { file: "guitar-nylon-55.wav", kind: "guitar", sound: "nylon", midi: 55 },
  { file: "bass-33.wav", kind: "bass", midi: 33 },
  { file: "drum-kick-1.wav", kind: "drum", piece: "kick" },
  { file: "drum-kick-2.wav", kind: "drum", piece: "kick" },
  { file: "drum-snare-1.wav", kind: "drum", piece: "snare" },
  { file: "drum-hat-closed-1.wav", kind: "drum", piece: "hat-closed" },
  { file: "drum-ride-1.wav", kind: "drum", piece: "ride" },
  { file: "click-accent.wav", kind: "click-accent" },
  { file: "click-normal.wav", kind: "click-normal" },
  { file: "dead.wav", kind: "dead" },
];

const manifestOf = (samples: readonly SampleEntry[]): SampleManifest => ({ version: 2, sampleRate: SAMPLE_RATE, samples: [...samples] });

/** The base manifest with the first guitar sample's MIDI note replaced. */
const manifestWith = (guitarMidi: number): SampleManifest =>
  manifestOf(base.map((s, i) => (i === 0 ? { ...s, midi: guitarMidi } : s)));

describe("loadSampleSet", () => {
  it("keeps the softer takes of a drum apart, the first hard one going round with the medium ones", async () => {
    const softer: SampleEntry[] = [
      { file: "drum-snare-medium-1.wav", kind: "drum", piece: "snare", layer: "medium" },
      { file: "drum-snare-soft-1.wav", kind: "drum", piece: "snare", layer: "soft" },
    ];
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestOf([...base, ...softer])) });
    expect(set.kit.snare).toHaveLength(1);
    expect(set.kitLayers?.snare?.medium).toHaveLength(2);
    expect(set.kitLayers?.snare?.medium?.[1]).toBe(set.kit.snare?.[0]);
    expect(set.kitLayers?.snare?.soft).toHaveLength(1);
    expect(set.kitLayers?.kick).toBeUndefined();
  });

  it("decodes a well-formed manifest into the electric guitar, the bass, the kit and the clicks", async () => {
    const fetched: string[] = [];
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestOf(base), fetched) });
    expect(set.source).toBe("samples");
    expect(set.guitarSound).toBe("gretsch");
    expect(set.guitar.map((p) => p.midi)).toEqual([52, 64]);
    expect(set.bass.map((p) => p.midi)).toEqual([33]);
    expect(set.kit.kick?.length).toBe(2);
    expect(set.kit.snare?.length).toBe(1);
    expect(set.kit["hat-closed"]?.length).toBe(1);
    expect(set.kit.ride?.length).toBe(1);
    expect(set.kit.crash).toBeUndefined();
    // The nylon guitar is not fetched unless asked for.
    expect(fetched).not.toContain("/samples/guitar-nylon-55.wav");
    expect(fetched).toContain("/samples/guitar-gretsch-52.wav");
  });

  it("keeps every take of a note together, the hard ones apart from the soft", async () => {
    const more: SampleEntry[] = [
      { file: "guitar-gretsch-52-loud-2.wav", kind: "guitar", sound: "gretsch", midi: 52, layer: "loud" },
      { file: "guitar-gretsch-52-soft-1.wav", kind: "guitar", sound: "gretsch", midi: 52, layer: "soft" },
    ];
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestOf([...base, ...more])) });
    expect(set.reason).toBeUndefined();
    expect(set.guitar.map((g) => [g.midi, g.loud?.length, g.soft?.length])).toEqual([
      [52, 2, 1],
      [64, undefined, undefined],
    ]);
    expect(set.guitar[0]?.loud?.[0]).toBe(set.guitar[0]?.buffer);
  });

  it("loads the nylon guitar instead when asked, and only its guitar files", async () => {
    const fetched: string[] = [];
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", guitar: "nylon", fetch: serve(manifestOf(base), fetched) });
    expect(set.source).toBe("samples");
    expect(set.guitarSound).toBe("nylon");
    expect(set.guitar.map((p) => p.midi)).toEqual([55]);
    expect(fetched.filter((u) => u.includes("guitar-gretsch"))).toEqual([]);
  });

  it.each([1e9, -1, 128, 127.5, Number.NaN])("falls back to the synthesized set when a guitar sample's MIDI note is %s", async (midi) => {
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestWith(midi)) });
    expect(set.source).toBe("synth");
    expect(set.reason).toMatch(/midi/i);
  });

  it("accepts the whole MIDI range 0 to 127 for a guitar sample", async () => {
    for (const midi of [0, 127]) {
      const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestWith(midi)) });
      expect(set.source, `MIDI ${midi}`).toBe("samples");
    }
  });

  it.each([
    ["no bass sample", base.filter((s) => s.kind !== "bass"), /bass/],
    ["no snare", base.filter((s) => s.piece !== "snare"), /snare/],
    ["no closed hat", base.filter((s) => s.piece !== "hat-closed"), /hat-closed/],
    ["no electric guitar", base.filter((s) => s.sound !== "gretsch"), /guitar/],
    ["an unknown kit piece", [...base, { file: "drum-cowbell-1.wav", kind: "drum", piece: "cowbell" }], /piece/],
    ["a guitar with no sound", [...base, { file: "guitar-x-60.wav", kind: "guitar", midi: 60 }], /sound/],
    ["an old version-1 pluck entry", [...base, { file: "pluck-31.wav", kind: "pluck", midi: 31 }], /kind/],
    ["a file name that leaves the folder", [...base, { file: "../x.wav", kind: "dead" }], /entry/],
  ] as const)("falls back to the synthesized set with %s", async (_label, samples, reason) => {
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve(manifestOf(samples as unknown as SampleEntry[])) });
    expect(set.source).toBe("synth");
    expect(set.reason).toMatch(reason);
  });

  it("falls back on a version-1 manifest", async () => {
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: serve({ ...manifestOf(base), version: 1 }) });
    expect(set.source).toBe("synth");
    expect(set.reason).toMatch(/manifest/);
  });

  it("the synthesized fallback has a guitar, a bass and the three engine drum pieces", async () => {
    const set = await loadSampleSet(fakeContext(), { baseUrl: "/samples/", fetch: () => Promise.reject(new Error("offline")) });
    expect(set.source).toBe("synth");
    expect(set.guitar.length).toBeGreaterThan(5);
    expect(set.bass.length).toBeGreaterThan(5);
    for (const piece of ["kick", "snare", "hat-closed"] as const) expect(set.kit[piece]?.length, piece).toBe(1);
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
