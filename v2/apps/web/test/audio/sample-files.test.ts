import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkKeys, keysSample } from "../../src/audio/keysSamples";
import { RECORDED_SETS, licensesMarkdown, synthSampleFiles } from "../../src/audio/sampleFiles";
import { KIT_PIECES, type SampleManifest } from "../../src/audio/samples";
import { decodeWav } from "../../src/audio/wav";

const samplesDir = fileURLToPath(new URL("../../public/samples/", import.meta.url));
const manifest = JSON.parse(readFileSync(`${samplesDir}manifest.json`, "utf8")) as SampleManifest;
const keys = checkKeys(JSON.parse(readFileSync(`${samplesDir}keys.json`, "utf8"))).samples;

/** Every WAV of the manifest, decoded once. */
const decoded = new Map(
  manifest.samples.map((s) => {
    const bytes = readFileSync(`${samplesDir}${s.file}`);
    // Mono 16-bit PCM: channel count at byte 22, bits per sample at 34 of a plain 44-byte header.
    return [s.file, { entry: s, bytes, wav: decodeWav(bytes), channels: bytes.readUInt16LE(22), bits: bytes.readUInt16LE(34) }] as const;
  }),
);

const peak = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const rmsDb = (x: Float32Array, from: number, to: number): number => {
  let s = 0;
  const end = Math.min(to, x.length);
  for (let i = from; i < end; i++) s += (x[i] as number) ** 2;
  return 10 * Math.log10(s / Math.max(1, end - from));
};

const recorded = manifest.samples.filter((s) => s.kind === "guitar" || s.kind === "bass" || s.kind === "drum");

describe("public/samples", () => {
  it("holds the WAVs of the two lists, the lists, LICENSES.md and the licenses folder, and nothing else (no synthesized pluck or drum files)", () => {
    const names = readdirSync(samplesDir).sort();
    expect(names).toEqual([...manifest.samples.map((s) => s.file), ...keys.map((k) => k.file), "LICENSES.md", "keys.json", "licenses", "manifest.json"].sort());
    expect(names.some((n) => n.startsWith("pluck-"))).toBe(false);
  });

  it("keeps the synthesized clicks and dead note, byte for byte what the generator writes", () => {
    const files = synthSampleFiles();
    expect(files.map((f) => f.name).sort()).toEqual(["click-accent.wav", "click-normal.wav", "dead.wav"]);
    for (const f of files) {
      expect(readFileSync(`${samplesDir}${f.name}`).equals(Buffer.from(f.bytes)), `${f.name} differs from the generator's output`).toBe(true);
    }
    const again = synthSampleFiles();
    for (const [i, f] of files.entries()) expect(Buffer.from(again[i]!.bytes).equals(Buffer.from(f.bytes)), f.name).toBe(true);
  });

  it("is a version-2 manifest: the recorded electric (77 takes) and nylon guitars, the finger bass (E1 to Eb2) and the kit", () => {
    expect(manifest.version).toBe(2);
    const guitar = (sound: string) => manifest.samples.filter((s) => s.kind === "guitar" && s.sound === sound);
    expect(guitar("gretsch").length).toBe(77);
    expect(guitar("nylon").length).toBeGreaterThanOrEqual(15);
    expect(manifest.samples.filter((s) => s.kind === "bass").map((s) => s.midi)).toEqual([28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39]);
    for (const s of manifest.samples) {
      if (s.kind === "guitar" || s.kind === "bass") expect(Number.isInteger(s.midi), s.file).toBe(true);
      else expect(s.midi, s.file).toBeUndefined();
      if (s.kind === "drum") expect(KIT_PIECES).toContain(s.piece);
    }
  });

  it("stores every file as mono 16-bit PCM at the manifest's rate, audible and not clipped", () => {
    for (const [file, d] of decoded) {
      expect(d.wav, file).toBeDefined();
      expect(d.channels, file).toBe(1);
      expect(d.bits, file).toBe(16);
      expect(d.wav!.sampleRate, file).toBe(manifest.sampleRate);
      const p = peak(d.wav!.data);
      expect(p, `${file} peak`).toBeGreaterThan(0.05);
      expect(p, `${file} peak`).toBeLessThan(0.99);
    }
  });

  it("trims each recording: it starts at its attack (within 10 dB of its peak in the first 15 ms), fades to silence and is capped in length", () => {
    for (const s of recorded) {
      const x = decoded.get(s.file)!.wav!.data;
      const sr = manifest.sampleRate;
      expect(peak(x.subarray(0, Math.round(0.015 * sr))), `${s.file} attack`).toBeGreaterThan(peak(x) * 10 ** (-10 / 20));
      expect(Math.abs(x[0] as number), `${s.file} first sample`).toBeLessThan(0.05);
      expect(Math.abs(x[x.length - 1] as number), `${s.file} last sample`).toBeLessThan(1e-3);
      expect(x.length / sr, `${s.file} length`).toBeLessThanOrEqual(s.kind === "drum" ? 4 : 4.5);
    }
  });

  it("matches loudness within each instrument: the first 400 ms of every note within 1.5 dB of the instrument's median", () => {
    const groups: Record<string, number[]> = {};
    for (const s of recorded) {
      if (s.kind === "drum") continue;
      const key = s.kind === "guitar" ? `guitar-${s.sound}` : "bass";
      const x = decoded.get(s.file)!.wav!.data;
      (groups[key] ??= []).push(rmsDb(x, 0, Math.round(0.4 * manifest.sampleRate)));
    }
    expect(Object.keys(groups).sort()).toEqual(["bass", "guitar-gretsch", "guitar-nylon"]);
    for (const [key, levels] of Object.entries(groups)) {
      const median = [...levels].sort((a, b) => a - b)[Math.floor(levels.length / 2)] as number;
      for (const l of levels) expect(Math.abs(l - median), key).toBeLessThanOrEqual(1.5);
    }
  });

  it("matches the takes of each drum piece: their peaks within 0.5 dB", () => {
    for (const piece of KIT_PIECES) {
      const peaks = recorded.filter((s) => s.piece === piece).map((s) => 20 * Math.log10(peak(decoded.get(s.file)!.wav!.data)));
      expect(Math.max(...peaks) - Math.min(...peaks), piece).toBeLessThanOrEqual(0.5);
    }
  });

  it("keeps the payload bounded: under 21 MB in all, under 17 MB for what loads by default (no nylon)", () => {
    const size = (s: { file: string }) => statSync(`${samplesDir}${s.file}`).size;
    const total = manifest.samples.reduce((n, s) => n + size(s), 0);
    const byDefault = manifest.samples.filter((s) => s.sound !== "nylon").reduce((n, s) => n + size(s), 0);
    expect(total).toBeLessThan(21 * 1024 * 1024);
    expect(byDefault).toBeLessThan(17 * 1024 * 1024);
  });
});

describe("the electric piano", () => {
  it("has a recording for every note and velocity of its range, none of them stretched by more than three semitones", () => {
    for (let midi = 38; midi <= 78; midi++) {
      for (const velocity of [48, 72, 73, 95, 96, 111]) {
        const sample = keysSample(keys, midi, velocity);
        expect(sample, `${String(midi)} at ${String(velocity)}`).toBeDefined();
        expect(sample!.notes[0] <= midi && midi <= sample!.notes[1], `${sample!.file} for ${String(midi)}`).toBe(true);
        expect(sample!.velocities[0] <= velocity && velocity <= sample!.velocities[1], `${sample!.file} at ${String(velocity)}`).toBe(true);
        expect(Math.abs(midi - sample!.midi), sample!.file).toBeLessThanOrEqual(3);
      }
    }
  });

  it("goes round a piece that is inside each recording, and is under 7 MB, which only the Jam page loads", () => {
    for (const k of keys) {
      const wav = decodeWav(readFileSync(`${samplesDir}${k.file}`))!;
      const seconds = wav.data.length / wav.sampleRate;
      expect(k.loop[1], k.file).toBeLessThanOrEqual(seconds);
      expect(k.loop[1] - k.loop[0], k.file).toBeGreaterThan(0.005);
      expect(peak(wav.data), k.file).toBeGreaterThan(0.05);
    }
    expect(keys.reduce((n, k) => n + statSync(`${samplesDir}${k.file}`).size, 0)).toBeLessThan(7 * 1024 * 1024);
  });
});

describe("LICENSES.md and licenses/", () => {
  const text = readFileSync(`${samplesDir}LICENSES.md`, "utf8");

  it("is what licensesMarkdown writes for the committed manifest", () => {
    expect(text).toBe(licensesMarkdown(manifest, keys));
  });

  it("names each recorded set, its page and its license, and copies the set's license file", () => {
    expect(RECORDED_SETS.map((s) => s.id).sort()).toEqual(["bass", "gretsch", "keys", "kit", "nylon"]);
    for (const set of RECORDED_SETS) {
      expect(text).toContain(set.title);
      expect(set.url).toMatch(["gretsch", "keys"].includes(set.id) ? /^https:\/\/github\.com\/sfzinstruments\// : /^https:\/\/freepats\.zenvoid\.org\//);
      expect(text).toContain(set.url);
      expect(text).toContain(set.license);
      const copy = readFileSync(`${samplesDir}${set.licenseCopy}`, "utf8");
      expect(copy.length, set.licenseCopy).toBeGreaterThan(1000);
      expect(text).toContain(set.licenseCopy);
    }
    expect(readdirSync(`${samplesDir}licenses`).sort()).toEqual(RECORDED_SETS.map((s) => s.licenseCopy.replace("licenses/", "")).sort());
  });

  it("gives the CC BY 4.0 credit for the drums: Lars Muldjord's recordings, assembled by FreePats, trimmed and converted", () => {
    const kit = RECORDED_SETS.find((s) => s.id === "kit")!;
    expect(kit.license).toBe("CC BY 4.0");
    expect(readFileSync(`${samplesDir}${kit.licenseCopy}`, "utf8")).toMatch(/Attribution 4\.0 International/);
    expect(text).toMatch(/Lars Muldjord/);
    expect(text).toMatch(/FreePats/);
    expect(text).toMatch(/trimmed and converted/i);
    expect(text).toContain("https://creativecommons.org/licenses/by/4.0/");
  });

  it("lists every file, and says the clicks and dead note are generated in this repository", () => {
    for (const s of [...manifest.samples, ...keys]) expect(text).toContain(s.file);
    expect(text).toMatch(/synth\.ts/);
    expect(text).toMatch(/scripts\/samples\//);
  });
});
