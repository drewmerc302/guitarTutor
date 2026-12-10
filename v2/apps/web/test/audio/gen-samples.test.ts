import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { generateSampleFiles } from "../../src/audio/sampleFiles";

const samplesDir = fileURLToPath(new URL("../../public/samples/", import.meta.url));

let memo: ReturnType<typeof generateSampleFiles> | undefined;

describe("gen-samples", () => {
  // Computed inside each test (once), so a generator failure is reported per test.
  const files = (): ReturnType<typeof generateSampleFiles> => (memo ??= generateSampleFiles());

  it("generates the manifest, LICENSES.md and WAV files", () => {
    const names = files().map((f) => f.name);
    expect(names).toContain("manifest.json");
    expect(names).toContain("LICENSES.md");
    expect(names.filter((n) => n.endsWith(".wav")).length).toBeGreaterThan(5);
  });

  it("is byte-identical when run again", () => {
    const again = generateSampleFiles();
    expect(again.map((f) => f.name)).toEqual(files().map((f) => f.name));
    for (const [i, f] of files().entries()) {
      expect(Buffer.from(again[i]!.bytes).equals(Buffer.from(f.bytes)), f.name).toBe(true);
    }
  });

  it("equals the committed files in public/samples byte for byte, with no extra files", () => {
    const committed = readdirSync(samplesDir).sort();
    expect(committed).toEqual(files().map((f) => f.name).sort());
    for (const f of files()) {
      const onDisk = readFileSync(`${samplesDir}${f.name}`);
      expect(onDisk.equals(Buffer.from(f.bytes)), `${f.name} differs from the generator's output`).toBe(true);
    }
  });

  it("keeps the payload modest (under 3 MB in total)", () => {
    const total = files().reduce((s, f) => s + f.bytes.byteLength, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });

  it("lists every WAV in the manifest with its kind, and a MIDI note for each pluck", () => {
    const manifest = JSON.parse(new TextDecoder().decode(files().find((f) => f.name === "manifest.json")!.bytes)) as {
      samples: { file: string; kind: string; midi?: number }[];
    };
    const wavs = files().filter((f) => f.name.endsWith(".wav")).map((f) => f.name).sort();
    expect(manifest.samples.map((s) => s.file).sort()).toEqual(wavs);
    const kinds = new Set(manifest.samples.map((s) => s.kind));
    for (const k of ["pluck", "click-accent", "click-normal", "kick", "snare", "hat", "dead"]) expect(kinds).toContain(k);
    for (const s of manifest.samples) {
      if (s.kind === "pluck") expect(Number.isInteger(s.midi)).toBe(true);
      else expect(s.midi).toBeUndefined();
    }
  });

  it("states that byte-identical regeneration assumes the repository's pinned Node and V8 (Math.* last-ulp behaviour)", () => {
    const text = new TextDecoder().decode(files().find((f) => f.name === "LICENSES.md")!.bytes);
    expect(text).toMatch(/pinned Node/i);
    expect(text).toMatch(/V8/);
    expect(text).toMatch(/Math\.\*/);
    expect(text).toMatch(/last[- ](ulp|bit)/i);
  });

  it("records the sounds as generated in-repo, MIT, with no third-party material", () => {
    const text = new TextDecoder().decode(files().find((f) => f.name === "LICENSES.md")!.bytes);
    expect(text).toMatch(/gen-samples\.ts/);
    expect(text).toMatch(/MIT/);
    expect(text).toMatch(/no third-party/i);
    expect(text).toMatch(/byte-identical/i);
    for (const f of files()) if (f.name.endsWith(".wav")) expect(text).toContain(f.name);
  });
});
