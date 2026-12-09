/**
 * WP-20 security gate fixes: decompression caps, structural caps, time budget per bar, the
 * file-level string-assignment budget, file-text sanitising, option and input checks, the
 * strict UTF-8 decoder and the issue cap. Hostile inputs are built in memory.
 */

import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import type { Fretted } from "@gt/contracts";
import { importModel, modelCapFailure } from "../src/adapter.js";
import { decodeUtf8Text } from "../src/detect.js";
import { detectFormat, importScore } from "../src/index.js";
import { MAX_ISSUES, prescanAlphaTex, prescanMusicXml, sanitiseText } from "../src/limits.js";
import { createStringAssigner } from "../src/normalise.js";
import { readZipDirectory } from "../src/zip.js";
import { bytesOf, expectOk, firstTrack, fixtureBytes, fixtureGp7, importTex, trackNotes } from "./helpers.js";

const MB = 1024 * 1024;

interface ZipSpec {
  name: string;
  /** Entry data; omitted for an entry that only declares sizes (no data is written). */
  data?: Uint8Array;
  /** Deflate the data (method 8) instead of storing it (method 0). */
  deflate?: boolean;
  /** Declared sizes written to the central directory instead of the real ones. */
  declared?: { compressed: number; uncompressed: number };
}

/** A minimal zip (local headers, central directory, EOCD), per PKWARE APPNOTE 4.3. */
function zip(specs: readonly ZipSpec[]): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const spec of specs) {
    const name = Buffer.from(spec.name, "latin1");
    const raw = Buffer.from(spec.data ?? new Uint8Array(0));
    const body = spec.deflate ? deflateRawSync(raw) : raw;
    const compressed = spec.declared?.compressed ?? body.length;
    const uncompressed = spec.declared?.uncompressed ?? raw.length;
    const method = spec.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(compressed, 18);
    local.writeUInt32LE(uncompressed, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(method, 10);
    header.writeUInt32LE(compressed, 20);
    header.writeUInt32LE(uncompressed, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(specs.length & 0xffff, 8);
  eocd.writeUInt16LE(specs.length & 0xffff, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, eocd]));
}

function elapsed<T>(f: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = f();
  return { value, ms: performance.now() - start };
}

describe("H1 zip decompression caps", () => {
  it("a real deflate bomb (8 MB of zeros in about 8 KB) is too-complex before alphaTab inflates it", () => {
    const bomb = zip([{ name: "Content/score.gpif", data: new Uint8Array(8 * MB), deflate: true }]);
    expect(bomb.length).toBeLessThan(64 * 1024);
    expect(importScore(bomb, { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
    // Detected from the directory's entry name alone.
    expect(detectFormat(bomb)).toEqual({ ok: true, value: "gp" });
    expect(importScore(bomb)).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("declared sizes summing past 64 MB are too-complex even when no entry's ratio is high", () => {
    const specs: ZipSpec[] = Array.from({ length: 65 }, (_, i) => ({
      name: i === 0 ? "Content/score.gpif" : `Content/part${i}.bin`,
      declared: { compressed: MB, uncompressed: MB },
    }));
    const dir = readZipDirectory(zip(specs));
    expect(dir.kind).toBe("too-complex");
    expect(importScore(zip(specs), { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("an entry declaring more than 200 to 1 is too-complex; a tiny one is not", () => {
    const high = zip([{ name: "Content/score.gpif", declared: { compressed: 1000, uncompressed: 201_000 } }]);
    expect(readZipDirectory(high).kind).toBe("too-complex");
    const tiny = zip([{ name: "Content/score.gpif", declared: { compressed: 10, uncompressed: 4000 } }]);
    expect(readZipDirectory(tiny).kind).toBe("ok");
  });

  it("more than 10,000 entries, or a name over 1,024 bytes, is too-complex", () => {
    const many = zip(Array.from({ length: 10_001 }, (_, i) => ({ name: `f${i}` })));
    expect(importScore(many, { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
    const longName = zip([{ name: "a".repeat(1025) }, { name: "Content/score.gpif" }]);
    expect(importScore(longName, { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("detection reads entry names, never entry contents", () => {
    const decoy = zip([{ name: "notes.txt", data: bytesOf("Content/score.gpif") }]);
    expect(detectFormat(decoy)).toMatchObject({ ok: false, reason: "unrecognised-format" });
    const mixed = zip([
      { name: "META-INF/container.xml", data: bytesOf("<container/>") },
      { name: "readme.txt", data: bytesOf("Content/score.gpif") },
    ]);
    expect(detectFormat(mixed, "song.gp")).toEqual({ ok: true, value: "musicxml" });
  });

  it("a real GP7 export passes the directory caps and imports", () => {
    const gp7 = fixtureGp7("blues-12bar-bm");
    const dir = readZipDirectory(gp7);
    expect(dir.kind).toBe("ok");
    if (dir.kind === "ok") expect(dir.entries.map((e) => e.name)).toContain("Content/score.gpif");
    expect(importScore(gp7).ok).toBe(true);
  });

  it("a GPX container declaring more than 64 MB decompressed is too-complex", () => {
    const gpx = new Uint8Array(64);
    gpx.set(bytesOf("BCFZ"), 0);
    new DataView(gpx.buffer).setUint32(4, 100 * MB, true);
    expect(importScore(gpx, { filename: "a.gpx" })).toMatchObject({ ok: false, reason: "too-complex" });
  });
});

const xmlPart = (id: string, measures: number): string =>
  `<part id="${id}">${'<measure number="1"><note><rest/><duration>4</duration></note></measure>'.repeat(measures)}</part>`;
const xmlScore = (parts: readonly string[]): string => {
  const list = parts.map((_, i) => `<score-part id="P${i}"><part-name>p${i}</part-name></score-part>`).join("");
  return `<?xml version="1.0"?><score-partwise version="3.1"><part-list>${list}</part-list>${parts.join("")}</score-partwise>`;
};

describe("H2/H3 structural caps", () => {
  it("3,000,000 empty alphaTex bars (the report's 6 MB case) are too-complex quickly", () => {
    const text = "\\title x\n.\n3.3.1 " + "| ".repeat(3_000_000);
    const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(2000);
  });

  it("200 alphaTex tracks with one of 100,000 bars (the report's track x bar case) are too-complex quickly", () => {
    let text = "\\title x\n";
    for (let i = 0; i < 200; i++) text += `\\track "T${i}"\n` + "r.1 | ".repeat(i === 0 ? 100_000 : 1) + "\n";
    const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(2000);
  });

  it("MusicXML with a part of 10,001 measures, or 65 parts, is too-complex (representative of the 200k-measure case)", () => {
    const long = xmlScore([xmlPart("P0", 10_001), xmlPart("P1", 1)]);
    expect(importScore(bytesOf(long), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex" });
    const wide = xmlScore(Array.from({ length: 65 }, (_, i) => xmlPart(`P${i}`, 1)));
    expect(importScore(bytesOf(wide), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("the alphaTex pre-scan counts bars per track, staff and voice, not across the file", () => {
    const tracks = (n: number, bars: number): string =>
      Array.from({ length: n }, (_, i) => `\\track "T${i}"\n\\staff {tabs}\n${"r.1 | ".repeat(bars)}\n`).join("");
    expect(prescanAlphaTex(tracks(2, 6_000))).toBeNull();
    expect(prescanAlphaTex(`\\track "A"\n${"r.1 | ".repeat(6_000)}\\voice\n${"r.1 | ".repeat(6_000)}`)).toBeNull();
    expect(prescanAlphaTex(tracks(1, 10_001))).toMatchObject({ reason: "too-complex" });
    expect(prescanAlphaTex(tracks(64, 1))).toBeNull();
    expect(prescanAlphaTex(tracks(65, 1))).toMatchObject({ reason: "too-complex" });
    expect(prescanAlphaTex(tracks(30, 7_000))).toMatchObject({ reason: "too-complex" });
  });

  it("alphaTex beat multipliers and one-bar beat floods are bounded before alphaTab expands them", () => {
    for (const text of ["3.3.4*1000000 |", "(1.1 2.1 3.1).4*200000 |", "3.3*99999999999999999999 |"]) {
      const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
      expect(value).toMatchObject({ ok: false, reason: "too-complex" });
      expect(ms).toBeLessThan(100);
    }
    // The report's one bar of 1,000,000 beats (6 MB): rejected by the token bound, before parsing.
    const flood = "\\title x\n.\n" + "3.3.4 ".repeat(1_000_000) + "|";
    const { value, ms } = elapsed(() => importScore(bytesOf(flood), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(2000);
    expect(prescanAlphaTex("(1.1 2.1 3.1).4*100000 |")).toBeNull();
    expect(importTex("\\tuning (E4 B3 G3 D3 A2 E2)\n:4 3.3*4 |").score.tracks[0]?.bars[0]?.voices[0]).toHaveLength(4);
  });

  it("the MusicXML pre-scan ignores look-alike tags and handles timewise scores", () => {
    const lookalikes = `<score-partwise><part-list><score-part id="P0"/></part-list><part id="P0">${"<measure-style/><measure>".repeat(3)}</part></score-partwise>`;
    expect(prescanMusicXml(bytesOf(lookalikes))).toBeNull();
    const timewise = `<score-timewise>${'<measure number="1"><part id="P0"/><part id="P1"/></measure>'.repeat(10_001)}</score-timewise>`;
    expect(prescanMusicXml(bytesOf(timewise))).toMatchObject({ reason: "too-complex" });
    const timewiseOk = `<score-timewise>${'<measure number="1"><part id="P0"/><part id="P1"/></measure>'.repeat(100)}</score-timewise>`;
    expect(prescanMusicXml(bytesOf(timewiseOk))).toBeNull();
  });

  it("a binary GP7 file with 65 tracks is too-complex after alphaTab parses (no text pre-scan)", () => {
    const settings = new alphaTab.Settings();
    const tex = Array.from({ length: 65 }, (_, i) => `\\track "T${i}"\n3.3.1 |`).join("\n");
    const model = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings);
    const gp7 = new alphaTab.exporter.Gp7Exporter().export(model, settings);
    expect(importScore(gp7, { filename: "wide.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("the note cap stops counting at the first note over it", () => {
    const model = alphaTab.importer.ScoreLoader.loadAlphaTex("(3.3 5.2 3.1).4 (3.3 5.2).4 |", new alphaTab.Settings());
    expect(modelCapFailure(model)).toBeNull();
    expect(modelCapFailure(model, 5)).toBeNull();
    expect(modelCapFailure(model, 4)).toMatchObject({ reason: "too-complex" });
  });
});

describe("M1 time budget inside conversion", () => {
  it("a single long track is stopped by the budget between bars", () => {
    const text = "\\tuning (E4 B3 G3 D3 A2 E2)\n" + ":1 3.3 | ".repeat(300);
    let calls = 0;
    const clock = (): number => calls++;
    expect(importScore(bytesOf(text), { filename: "a.atex", clock, timeBudgetMs: 100 })).toMatchObject({
      ok: false,
      reason: "import-timeout",
    });
    expect(calls).toBeGreaterThan(100);
    expect(calls).toBeLessThan(110);
    expect(importScore(bytesOf(text), { filename: "a.atex", clock: () => 0, timeBudgetMs: 100 }).ok).toBe(true);
  });
});

describe("M2 file-level string-assignment budget", () => {
  const inst = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

  it("a spent budget places notes greedily on distinct strings at their written pitch", () => {
    const budget = { remaining: 0 };
    const assign = createStringAssigner(inst, budget);
    const chord = [48, 52, 55, 60, 64];
    const got = assign(chord.map((midi) => ({ midi })));
    expect(got.every((p) => p !== null)).toBe(true);
    const placed = got as Fretted[];
    expect(new Set(placed.map((p) => p.string)).size).toBe(chord.length);
    placed.forEach((p, i) => expect((inst.tuning[p.string - 1] ?? 0) + p.fret).toBe(chord[i]));
    expect(budget.remaining).toBe(0);
  });

  it("the budget is shared and spent across assigners", () => {
    const budget = { remaining: 50_000 };
    const a = createStringAssigner(inst, budget);
    const b = createStringAssigner(inst, budget);
    const dense = Array.from({ length: 16 }, (_, i) => ({ midi: 52 + i }));
    a(dense);
    const afterFirst = budget.remaining;
    expect(afterFirst).toBeLessThan(50_000);
    b(dense);
    b(dense);
    expect(budget.remaining).toBe(0);
    // Still answers, greedily, with the budget gone.
    expect(b([{ midi: 64 }])).toEqual([{ string: 1, fret: 0 }]);
  });

  it("300 dense 16-note notation-only chords (the report's case) import quickly with every placed note at its pitch", () => {
    const steps = ["E", "F", "G", "A", "B", "C", "D", "E", "F", "G", "A", "B", "C", "D", "E", "F"];
    let chord = "";
    for (let i = 0; i < 16; i++) {
      chord += `<note>${i ? "<chord/>" : ""}<pitch><step>${steps[i]}</step><octave>${3 + Math.floor(i / 5)}</octave></pitch><duration>1</duration></note>`;
    }
    const xml = `<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>x</part-name></score-part></part-list><part id="P1"><measure number="1">${chord.repeat(300)}</measure></part></score-partwise>`;
    const { value, ms } = elapsed(() => importScore(bytesOf(xml), { filename: "a.musicxml" }));
    expect(ms).toBeLessThan(2000);
    const { score } = expectOk(value);
    const track = firstTrack(score);
    for (const bar of track.bars) {
      for (const voice of bar.voices) {
        for (const beat of voice) {
          expect(new Set(beat.notes.map((n) => n.string)).size).toBe(beat.notes.length);
          for (const n of beat.notes) expect((track.instrument.tuning[n.string - 1] ?? 0) + track.instrument.capo + n.fret).toBe(n.midi);
        }
      }
    }
  });
});

describe("M3 file text", () => {
  it("names, titles, sections and beat text lose control and bidi characters and are cut to 200 code points", () => {
    const model = alphaTab.importer.ScoreLoader.loadAlphaTex("\\tuning (E4 B3 G3 D3 A2 E2)\n3.3.4 |", new alphaTab.Settings());
    const track = model.tracks[0];
    const beat = track?.staves[0]?.bars[0]?.voices[0]?.beats[0];
    const masterBar = model.masterBars[0];
    if (track === undefined || beat === undefined || masterBar === undefined) throw new Error("test model is incomplete");
    model.title = "A".repeat(5000);
    model.artist = "‮artist⁦";
    track.name = "evil\u001b[31m‮\nX\u0085";
    const section = new alphaTab.model.Section();
    section.text = "Verse⁩‪" + "s".repeat(300);
    masterBar.section = section;
    beat.text = "\u0007" + "\u{1F3B8}".repeat(250);
    const { score } = expectOk(importModel(model, "alphatex", {}));
    expect(score.title).toBe("A".repeat(200));
    expect(score.artist).toBe("artist");
    expect(firstTrack(score).name).toBe("evil[31mX");
    expect(score.masterBars[0]?.section).toBe("Verse" + "s".repeat(195));
    expect(firstTrack(score).bars[0]?.voices[0]?.[0]?.text).toBe("\u{1F3B8}".repeat(200));
  });

  it("issue messages quote at most 60 code points of a track name", () => {
    const name = "B".repeat(5000);
    const { score, report } = expectOk(importScore(bytesOf(`\\track "${name}"\nr.1 |`), { filename: "a.atex" }));
    expect(firstTrack(score).name).toBe("B".repeat(200));
    const empty = report.issues.find((i) => i.code === "empty-track");
    expect(empty?.message).toContain(`"${"B".repeat(60)}..."`);
    expect(empty?.message).not.toContain("B".repeat(61));
  });

  it("sanitiseText keeps ordinary text and stops at the cap", () => {
    expect(sanitiseText("Ré mineur é")).toBe("Ré mineur é");
    expect(sanitiseText(undefined)).toBe("");
    expect(sanitiseText("\u0000\u0009\u000a\u007f\u009f‫⁧ok")).toBe("ok");
    expect(sanitiseText("abcdef", 3)).toBe("abc");
  });
});

describe("L1 and L2 options and input", () => {
  const small = fixtureBytes("bend-full");

  it("maxBytes that is NaN, negative, zero or infinite falls back to the 20 MB default", () => {
    for (const maxBytes of [Number.NaN, -1, 0, Number.POSITIVE_INFINITY]) {
      expect(importScore(small, { filename: "a.atex", maxBytes }).ok).toBe(true);
    }
    const big = new Uint8Array(21 * MB);
    expect(importScore(big, { maxBytes: Number.NaN })).toMatchObject({ ok: false, reason: "file-too-large" });
  });

  it("timeBudgetMs that is not a finite positive number falls back to the 5 s default", () => {
    let now = 0;
    const slow = (): number => (now += 3000);
    expect(importScore(small, { filename: "a.atex", clock: slow, timeBudgetMs: Number.NaN })).toMatchObject({
      ok: false,
      reason: "import-timeout",
    });
    expect(importScore(small, { filename: "a.atex", clock: () => 0, timeBudgetMs: -5 }).ok).toBe(true);
  });

  it("a clock that returns a non-finite value counts as a spent budget", () => {
    expect(importScore(small, { filename: "a.atex", clock: () => Number.NaN })).toMatchObject({ ok: false, reason: "import-timeout" });
    let calls = 0;
    const laterNaN = (): number => (calls++ < 2 ? 0 : Number.NaN);
    expect(importScore(small, { filename: "a.atex", clock: laterNaN })).toMatchObject({ ok: false, reason: "import-timeout" });
  });

  it("bytes that are not a Uint8Array are corrupt-file", () => {
    for (const bad of ["hello", null, undefined, 42, new ArrayBuffer(8), [1, 2, 3]]) {
      expect(importScore(bad as unknown as Uint8Array)).toMatchObject({ ok: false, reason: "corrupt-file" });
    }
  });
});

describe("L3 strict UTF-8", () => {
  it("rejects noncharacters and accepts C1 controls (removed later by sanitiseText)", () => {
    expect(decodeUtf8Text(new Uint8Array([0xef, 0xbf, 0xbe]))).toBeNull();
    expect(decodeUtf8Text(new Uint8Array([0xef, 0xbf, 0xbf]))).toBeNull();
    expect(decodeUtf8Text(new Uint8Array([0xef, 0xb7, 0x90]))).toBeNull();
    expect(decodeUtf8Text(new Uint8Array([0xf4, 0x8f, 0xbf, 0xbf]))).toBeNull();
    expect(decodeUtf8Text(new Uint8Array([0xef, 0xbf, 0xbd]))).toBe("�");
    expect(decodeUtf8Text(new Uint8Array([0xc2, 0x85]))).toBe("\u0085");
  });
});

describe("L4 issue cap", () => {
  it("a file with more than 1,000 issues lists 999 and a summary that reuses an existing code at info level", () => {
    const text = "\\tuning (E4 B3 G3 D3 A2 E2)\n" + ":4 3.3 | ".repeat(1200);
    const { report } = expectOk(importScore(bytesOf(text), { filename: "a.atex" }));
    expect(report.issues).toHaveLength(MAX_ISSUES);
    const summary = report.issues.at(-1);
    expect(summary).toMatchObject({ severity: "info", code: "bar-underfilled" });
    expect(summary?.where).toBeUndefined();
    expect(summary?.message).toContain("201 more issues");
    expect(report.issues.slice(0, -1).every((i) => i.code === "bar-underfilled" && i.severity === "warn")).toBe(true);
  });
});

describe("chord-unparsed", () => {
  it("a chord name parseChord rejects raises one info issue and is kept as beat text", () => {
    const { score, report } = expectOk(
      importScore(bytesOf('\\tuning (E4 B3 G3 D3 A2 E2)\n:4 3.3{ch "Xyzzy#"} 5.3{ch "Am"} 7.3 7.3 |'), { filename: "a.atex" }),
    );
    const unparsed = report.issues.filter((i) => i.code === "chord-unparsed");
    expect(unparsed).toEqual([
      expect.objectContaining({ severity: "info", where: { track: firstTrack(score).id, bar: 0 } }),
    ]);
    expect(unparsed[0]?.message).toContain('"Xyzzy#"');
    const beats = firstTrack(score).bars[0]?.voices[0] ?? [];
    expect(beats[0]?.text).toBe("Xyzzy#");
    expect(beats[1]?.chord).toBeDefined();
    expect(trackNotes(firstTrack(score))).toHaveLength(4);
  });
});
