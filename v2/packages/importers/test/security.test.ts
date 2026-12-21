/**
 * WP-20 security gate fixes: decompression caps, structural caps, time budget per bar, the
 * file-level string-assignment budget, file-text sanitising, option and input checks, the
 * strict UTF-8 decoder and the issue cap. Hostile inputs are built in memory.
 */

import { deflateRawSync, inflateRawSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import * as fc from "fast-check";
import * as alphaTab from "@coderline/alphatab";
import type { Fretted } from "@gt/contracts";
import { fcParams } from "@gt/testkit";
import { importModel, isOverflowError, modelCapFailure } from "../src/adapter.js";
import { decodeUtf8Text } from "../src/detect.js";
import { detectFormat, importScore } from "../src/index.js";
import {
  MAX_BEND_POINTS,
  MAX_BEND_POINTS_PER_OBJECT,
  MAX_GPIF_TRACK_ARTICULATIONS,
  MAX_GPIF_WHAMMY_PER_BEAT,
  MAX_IDENTIFIER_CHARS,
  MAX_ISSUES,
  MAX_MUSICXML_MEASURE_NOTES,
  MAX_NOTES_PER_BEAT,
  MAX_SAME_CHILDREN,
  prescanAlphaTex,
  prescanGpif,
  prescanMusicXml,
  sanitiseText,
  scanMusicXml,
} from "../src/limits.js";
import { createStringAssigner } from "../src/normalise.js";
import { MAX_ZIP_ENTRIES, readZipDirectory } from "../src/zip.js";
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

  it("more than 1,000 entries, or a name over 1,024 bytes, is too-complex", () => {
    const many = zip(Array.from({ length: 1_001 }, (_, i) => ({ name: `f${i}` })));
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

  it("a GPX container declaring more than the 20 MiB decoding limit decompressed is too-complex", () => {
    const gpx = new Uint8Array(64);
    gpx.set(bytesOf("BCFZ"), 0);
    new DataView(gpx.buffer).setUint32(4, 20 * MB + 1, true);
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
  it("3,000,000 empty alphaTex bars (the report's 6 MB case) are file-too-large before any parsing", () => {
    const text = "\\title x\n.\n3.3.1 " + "| ".repeat(3_000_000);
    const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "file-too-large" });
    expect(ms).toBeLessThan(2000);
  });

  it("200 alphaTex tracks with one of 100,000 bars (the report's track x bar case) are file-too-large quickly", () => {
    let text = "\\title x\n";
    for (let i = 0; i < 200; i++) text += `\\track "T${i}"\n` + "r.1 | ".repeat(i === 0 ? 100_000 : 1) + "\n";
    const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "file-too-large" });
    expect(ms).toBeLessThan(2000);
  });

  it("MusicXML with a part of 10,001 measures, or 65 parts, is too-complex (representative of the 200k-measure case)", () => {
    const long = xmlScore([xmlPart("P0", 10_001), xmlPart("P1", 1)]);
    expect(importScore(bytesOf(long), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex" });
    const wide = xmlScore(Array.from({ length: 65 }, (_, i) => xmlPart(`P${i}`, 1)));
    expect(importScore(bytesOf(wide), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("the alphaTex pre-scan bounds track-bars by size times the \\track, \\staff and \\voice tags plus one", () => {
    const tracks = (n: number, bars: number): string =>
      Array.from({ length: n }, (_, i) => `\\track "T${i}"\n\\staff {tabs}\n${"r.1 | ".repeat(bars)}\n`).join("");
    // 2 tracks x 2 staff tags: 5 x size, under 200,000 while the text is under 40,000 characters.
    expect(prescanAlphaTex(tracks(2, 3_000))).toBeNull();
    expect(prescanAlphaTex(tracks(2, 6_000))).toMatchObject({ reason: "too-complex" });
    expect(prescanAlphaTex(`\\track "A"\n${"r.1 | ".repeat(5_000)}\\voice\n${"r.1 | ".repeat(5_000)}`)).toBeNull();
    const bare = Array.from({ length: 64 }, (_, i) => `\\track "T${i}"\nr.1 |\n`).join("");
    expect(prescanAlphaTex(bare)).toBeNull();
    expect(prescanAlphaTex(tracks(64, 1))).toMatchObject({ reason: "too-complex" });
  });

  it("alphaTex beat multipliers are bounded before alphaTab expands them", () => {
    for (const text of ["3.3.4*1000000 |", "(1.1 2.1 3.1).4*200000 |", "3.3*99999999999999999999 |"]) {
      const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
      expect(value).toMatchObject({ ok: false, reason: "too-complex" });
      expect(ms).toBeLessThan(100);
    }
    expect(prescanAlphaTex("(1.1 2.1 3.1).4*1000 |")).toBeNull();
    expect(prescanAlphaTex("(1.1 2.1 3.1).4*1001 |")).toMatchObject({ reason: "too-complex" });
    expect(importTex("\\tuning (E4 B3 G3 D3 A2 E2)\n:4 3.3*4 |").score.tracks[0]?.bars[0]?.voices[0]).toHaveLength(4);
  });

  it("the MusicXML pre-scan ignores look-alike tags and handles timewise scores", () => {
    const lookalikes = `<score-partwise><part-list><score-part id="P0"/></part-list><part id="P0">${"<measure-style/><measure>".repeat(3)}</part></score-partwise>`;
    expect(prescanMusicXml(lookalikes)).toBeNull();
    const timewise = `<score-timewise>${'<measure number="1"><part id="P0"/><part id="P1"/></measure>'.repeat(10_001)}</score-timewise>`;
    expect(prescanMusicXml(timewise)).toMatchObject({ reason: "too-complex" });
    const timewiseOk = `<score-timewise>${'<measure number="1"><part id="P0"/><part id="P1"/></measure>'.repeat(100)}</score-timewise>`;
    expect(prescanMusicXml(timewiseOk)).toBeNull();
  });

  it("a binary GP7 file with 65 tracks is too-complex (the guard stops alphaTab at the cap)", () => {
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

  it("spaces around a chord name are ignored; a space inside it is not", () => {
    const { score, report } = expectOk(
      importScore(
        bytesOf('\\tuning (E4 B3 G3 D3 A2 E2)\n:4 3.3{ch "C "} 5.3{ch "  D/F#"} 7.3{ch "G (F#)"} 7.3 |'),
        { filename: "a.atex" },
      ),
    );
    const beats = firstTrack(score).bars[0]?.voices[0] ?? [];
    expect(beats[0]?.chord).toEqual({ root: { letter: "C", accidental: 0 }, quality: "maj" });
    expect(beats[0]?.text).toBeUndefined();
    expect(beats[1]?.chord).toMatchObject({ root: { letter: "D" }, bass: { letter: "F", accidental: 1 } });
    expect(beats[2]?.chord).toBeUndefined();
    expect(beats[2]?.text).toBe("G (F#)");
    expect(report.issues.filter((i) => i.code === "chord-unparsed")).toHaveLength(1);
  });
});

/**
 * A minimal Guitar Pro 3.00 file: `tracks` tracks of six strings, `bars` bars, each voice
 * holding `beats` empty beats (flags 0, quarter, no strings). Pass `declared` to write other
 * counts into the header than the body holds.
 */
function gp3(bars: number, tracks: number, beats: number, declared = { bars, tracks }): Uint8Array {
  const out: number[] = [];
  const u8 = (v: number): void => {
    out.push(v & 255);
  };
  const i32 = (v: number): void => {
    for (let k = 0; k < 4; k++) u8(v >> (8 * k));
  };
  const padded = (s: string, size: number): void => {
    u8(s.length);
    for (let k = 0; k < size; k++) u8(k < s.length ? s.charCodeAt(k) : 0);
  };
  padded("FICHIER GUITAR PRO v3.00", 30);
  for (let k = 0; k < 8; k++) {
    i32(1);
    u8(0);
  }
  i32(0); // notice lines
  u8(0); // triplet feel
  i32(120); // tempo
  i32(0); // key
  for (let k = 0; k < 64 * 12; k++) u8(0); // MIDI channels
  i32(declared.bars);
  i32(declared.tracks);
  for (let b = 0; b < bars; b++) u8(0);
  for (let t = 0; t < tracks; t++) {
    u8(0);
    padded("t", 40);
    i32(6);
    for (let k = 0; k < 7; k++) i32(40 + k);
    for (const v of [1, 1, 2, 24, 0]) i32(v);
    for (let k = 0; k < 4; k++) u8(0);
  }
  for (let b = 0; b < bars; b++) {
    for (let t = 0; t < tracks; t++) {
      i32(beats);
      for (let k = 0; k < beats * 3; k++) u8(0);
    }
  }
  return new Uint8Array(out);
}

describe("WP-20 round 2 regressions", () => {
  it("H1: alphaTex holding a MusicXML marker is detected and parsed as alphaTex, with its pre-scan", () => {
    const text = "// <score-partwise\n\\title x\n.\n3.3.4 " + "| ".repeat(30_000);
    expect(detectFormat(bytesOf(text))).toEqual({ ok: true, value: "alphatex" });
    const { value, ms } = elapsed(() => importScore(bytesOf(text)));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(2000);
    expect(importScore(bytesOf("// <score-partwise\n\\title x\n.\n3.3.4*100000000"))).toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("H1: only the detected format's importer runs, and MusicXML is recognised by its root element", () => {
    const text = "\u0018FICHIER GUITAR PRO v3.00\n\\title x\n.\n" + "3.3.4 | ".repeat(1_000);
    expect(detectFormat(bytesOf(text))).toEqual({ ok: true, value: "gp3" });
    // Read as a GP3 header, the alphaTex text gives a notice-line count past alphaTab's limit.
    expect(importScore(bytesOf(text))).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("notice lines") });
    expect(detectFormat(bytesOf("<?xml version='1.0'?><!-- c --><html><score-partwise/></html>"))).toMatchObject({ ok: false });
    const prolog = "﻿<?xml version='1.0'?>\n<!-- a -->\n<!DOCTYPE score-partwise [<!ENTITY a 'b'>]>\n<score-timewise version='3.1'/>";
    expect(detectFormat(bytesOf(prolog))).toEqual({ ok: true, value: "musicxml" });
  });

  it("H2: fused beats cost at least one byte each, so the 64 KB alphaTex cap bounds them", () => {
    const flood = "\\title x\n.\n" + "(1.1)".repeat(1_500_000);
    expect(importScore(bytesOf(flood), { filename: "a.atex" })).toMatchObject({ ok: false, reason: "file-too-large" });
    const atCap = "\\title x\n.\n" + "(1.1)".repeat(13_000);
    expect(atCap.length).toBeLessThanOrEqual(64 * 1024);
    const { value, ms } = elapsed(() => importScore(bytesOf(atCap), { filename: "a.atex" }));
    expect(value.ok).toBe(true);
    expect(ms).toBeLessThan(2000);
  });

  it("H3: a multiplier is charged across whitespace and comments, and any value above 1,000 is too-complex", () => {
    for (const text of ["(1.1 2.2 3.3 4.4 5.5 6.6 ) *400000", "3.3.4*/*x*/100000", "3.3.4 * 0001001"]) {
      expect(prescanAlphaTex(text)).toMatchObject({ reason: "too-complex" });
    }
    expect(prescanAlphaTex("(1.1 2.2 3.3 4.4 5.5 6.6 ) *1000 ")).toBeNull();
    expect(prescanAlphaTex("(1.1 2.2 3.3 4.4 5.5 6.6 ) *1000 ".repeat(10))).toMatchObject({ reason: "too-complex" });
  });

  it("H4: bars opened by meta tags instead of pipes stop at the master-bar cap", () => {
    const tags = "\\title x\n.\n" + "r \\ro ".repeat(10_500);
    const { value, ms } = elapsed(() => importScore(bytesOf(tags), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(2000);
    const fused = "\\title x\n.\n" + "(1.1)\\ro".repeat(200_000);
    expect(importScore(bytesOf(fused), { filename: "a.atex" })).toMatchObject({ ok: false, reason: "file-too-large" });
  });

  it("H5: \\voice tags multiply the track-bar bound before alphaTab gives every bar every voice", () => {
    const text = "\\title x\n.\n" + "\\voice ".repeat(4_000) + "3.3.4 | ".repeat(4_000);
    const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(100);
  });

  it("H6: Guitar Pro 3 to 5 header counts are checked before alphaTab parses", () => {
    expect(importScore(gp3(2, 1, 1), { filename: "a.gp3" }).ok).toBe(true);
    const wide = gp3(1, 1, 0, { bars: 150, tracks: 100 });
    const { value, ms } = elapsed(() => importScore(wide, { filename: "a.gp3" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(100);
    expect(importScore(gp3(1, 1, 0, { bars: 10_001, tracks: 1 }), { filename: "a.gp3" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(gp3(1, 1, 0, { bars: 4_000, tracks: 64 }), { filename: "a.gp3" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(gp3(2, 1, 1).subarray(0, 120), { filename: "a.gp3" })).toMatchObject({ ok: false, reason: "corrupt-file" });
    // The report's 100 tracks x 150 bars x 100 beats (4.6 MB) is over the 2 MB Guitar Pro 3 to 5 cap.
    expect(importScore(gp3(150, 100, 100), { filename: "a.gp3" })).toMatchObject({ ok: false, reason: "file-too-large" });
  });

  it("M3: parts and measures inside comments, CDATA and processing instructions do not reset the counts", () => {
    let parts = "";
    for (let i = 0; i < 20_000; i++) parts += (i % 50 === 0 ? '<!-- <measure n="x"> -->' : "") + '<part id="P1"/>';
    const timewise = `<?xml version="1.0"?><score-timewise><part-list><score-part id="P1"/></part-list><measure number="1">${parts}</measure></score-timewise>`;
    const { value, ms } = elapsed(() => importScore(bytesOf(timewise), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(500);
    let measures = "";
    for (let i = 0; i < 10_001; i++) measures += (i % 200 === 0 ? "<!-- <part x> --><![CDATA[<part>]]><?pi <part>?>" : "") + "<measure/>";
    const partwise = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"/></part-list><part id="P1">${measures}</part></score-partwise>`;
    expect(prescanMusicXml(partwise)).toMatchObject({ reason: "too-complex" });
  });

  it("M4: alphaTab's overflow error (not exported at runtime) becomes too-complex, also when wrapped", () => {
    // 101 beats in one voice passes the header checks; alphaTab's own loop limit is 100.
    const { value, ms } = elapsed(() => importScore(gp3(1, 1, 101), { filename: "a.gp3" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(100);
    let overflow: unknown;
    try {
      const importer = alphaTab.Environment.buildImporters().find((i) => i.name === "Guitar Pro 3-5");
      importer?.init(alphaTab.io.ByteBuffer.fromBuffer(gp3(1, 1, 101)), new alphaTab.Settings());
      importer?.readScore();
    } catch (e) {
      overflow = e;
    }
    expect(isOverflowError(overflow)).toBe(true);
    expect(isOverflowError(new Error("wrapped", { cause: overflow }))).toBe(true);
    expect(isOverflowError(new alphaTab.AlphaTabError(alphaTab.AlphaTabErrorType.General, "other"))).toBe(false);
    expect(isOverflowError(new Error("maxDecodingBufferSize"))).toBe(false);
    // A zip entry whose headers both declare 100 bytes but which inflates past the 20 MiB
    // decoding limit: alphaTab's overflow, wrapped by its GP7 importer.
    const lying = zip([{ name: "Content/score.gpif", data: new Uint8Array(21 * MB), deflate: true, declared: { compressed: 1, uncompressed: 100 } }]);
    const lyingResult = importScore(lying, { filename: "a.gp" });
    expect(lyingResult).toMatchObject({ ok: false, reason: "too-complex" });
    expect(lyingResult.ok ? "" : lyingResult.message).toContain("parser's own limits");
  });

  it("M2: GPIF content inside a zip is bounded while alphaTab parses it (one bar referenced by 100 master bars)", () => {
    const masterBars = "<MasterBar><Time>4/4</Time><Bars>0</Bars></MasterBar>".repeat(100);
    const beats = Array.from({ length: 100 }, () => "0").join(" ");
    const gpif =
      `<GPIF><Score><Title>x</Title></Score><MasterTrack><Tracks>0</Tracks></MasterTrack><Tracks><Track id="0"><Name>t</Name></Track></Tracks>` +
      `<MasterBars>${masterBars}</MasterBars><Bars><Bar id="0"><Voices>0</Voices></Bar></Bars><Voices><Voice id="0"><Beats>${beats}</Beats></Voice></Voices>` +
      `<Beats><Beat id="0"><Rhythm ref="0"/></Beat></Beats><Rhythms><Rhythm id="0"><NoteValue>Quarter</NoteValue></Rhythm></Rhythms></GPIF>`;
    const file = zip([{ name: "Content/score.gpif", data: bytesOf(gpif), deflate: true }]);
    const { value, ms } = elapsed(() => importScore(file, { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(500);
  });

  it("L1: sanitiseText removes invisible format, separator, surrogate and noncharacter code points", () => {
    const hidden = "a​b‌c‍d‎e‏f g h؜i﻿j\u{E0041}k\uD800l﷐m\u{10FFFF}n";
    expect(sanitiseText(hidden)).toBe("abcdefghijklmn");
  });

  it("L2: the zip entry count comes from walking the central directory, never from the end record's count", () => {
    const withCount = (bytes: Uint8Array, count: number): Uint8Array => {
      const copy = bytes.slice();
      const view = new DataView(copy.buffer);
      view.setUint16(copy.length - 22 + 8, count, true);
      view.setUint16(copy.length - 22 + 10, count, true);
      return copy;
    };
    const twenty = zip(Array.from({ length: 20 }, (_, i) => ({ name: i === 0 ? "Content/score.gpif" : `f${i}` })));
    expect(readZipDirectory(withCount(twenty, 1)).kind).toBe("corrupt");
    expect(importScore(withCount(twenty, 1), { filename: "a.gp" })).toMatchObject({ ok: false, reason: "corrupt-file" });
    const many = zip(Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({ name: `f${i}` })));
    expect(readZipDirectory(withCount(many, 1)).kind).toBe("too-complex");
  });
});

/** The entries of a zip written by alphaTab's exporter, read through its central directory. */
function unzip(bytes: Uint8Array): { name: string; data: Uint8Array }[] {
  const z = Buffer.from(bytes);
  let end = z.length - 22;
  while (z.readUInt32LE(end) !== 0x06054b50) end--;
  let p = z.readUInt32LE(end + 16);
  const entries: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < z.readUInt16LE(end + 10); i++) {
    const [nameLength, extraLength, commentLength] = [z.readUInt16LE(p + 28), z.readUInt16LE(p + 30), z.readUInt16LE(p + 32)];
    const at = z.readUInt32LE(p + 42);
    const start = at + 30 + z.readUInt16LE(at + 26) + z.readUInt16LE(at + 28);
    const raw = z.subarray(start, start + z.readUInt32LE(p + 20));
    entries.push({ name: z.toString("latin1", p + 46, p + 46 + nameLength), data: z.readUInt16LE(p + 10) === 0 ? raw : inflateRawSync(raw) });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** A GP7 file exported by alphaTab from alphaTex, with its `score.gpif` edited and other entries replaced. */
function gp7(tex: string, edit: (gpif: string) => string = (g) => g, replace: Readonly<Record<string, Uint8Array>> = {}): Uint8Array {
  const settings = new alphaTab.Settings();
  const model = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings);
  const entries = unzip(new alphaTab.exporter.Gp7Exporter().export(model, settings));
  return zip(
    entries.map(({ name, data }) => {
      const key = name.slice(name.lastIndexOf("/") + 1);
      const body = key === "score.gpif" ? bytesOf(edit(Buffer.from(data).toString("utf8"))) : (replace[key] ?? data);
      return { name, data: body, deflate: true };
    }),
  );
}

const HAMMER_TEX = "\\title x\n.\n3.3{h}.4 4.3.4 | r.4";
/** Beat 0 of the exported HAMMER_TEX GPIF holds `n` copies of note 0 and is followed by `m` rest beats (beat 2). */
const crowdBeat = (g: string, n: number, m: number): string =>
  g
    .replace(/(<Beat id="0">[\s\S]*?<Notes>)[^<]*(<\/Notes>)/, `$1${Array<string>(n).fill("0").join(" ")}$2`)
    .replace(/<Voice id="0"><Beats>[^<]*<\/Beats>/, `<Voice id="0"><Beats>${["0", ...Array<string>(m).fill("2")].join(" ")}</Beats>`);

/** A MusicXML score of one part whose single measure holds `body`. */
const mxOne = (body: string, attributes = ""): string =>
  `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>` +
  `<part id="P1"><measure number="1"><attributes><divisions>1</divisions>${attributes}</attributes>${body}</measure></part></score-partwise>`;
const MX_NOTE = "<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>";

/** BCFS payload whose every aligned int is 1 and every sector a file entry: alphaTab's sector walk is quadratic in it. */
function quadraticGpx(length: number): Uint8Array {
  const data = Buffer.alloc(length);
  for (let at = 0; at + 4 <= length; at += 4) data.writeInt32LE(1, at);
  for (let at = 4096; at + 4096 <= length; at += 4096) {
    data.writeInt32LE(2, at);
    data.writeInt32LE(1, at + 140);
  }
  data.writeInt32LE(0, length - 4);
  return data;
}

/** A BCFZ container that decompresses to `inner`: literals for its first `literal` bytes, then copies from `period` bytes back. */
function bcfz(inner: Uint8Array, literal: number, period: number): Uint8Array {
  const out: number[] = [];
  let current = 0;
  let count = 0;
  const bit = (b: number): void => {
    current = (current << 1) | b;
    if (++count === 8) {
      out.push(current);
      current = count = 0;
    }
  };
  const msb = (v: number, n: number): void => {
    for (let i = n - 1; i >= 0; i--) bit((v >> i) & 1);
  };
  const lsb = (v: number, n: number): void => {
    for (let i = 0; i < n; i++) bit((v >> i) & 1);
  };
  for (const c of [0x42, 0x43, 0x46, 0x5a]) msb(c, 8);
  for (let k = 0; k < 4; k++) msb((inner.length >> (8 * k)) & 255, 8);
  let pos = 0;
  const literals = (upTo: number): void => {
    while (pos < upTo) {
      const size = Math.min(3, upTo - pos);
      bit(0);
      lsb(size, 2);
      for (let k = 0; k < size; k++) msb(inner[pos++] as number, 8);
    }
  };
  literals(literal);
  while (pos < inner.length - 8) {
    const size = Math.min(period, inner.length - 8 - pos);
    bit(1);
    msb(15, 4);
    lsb(period, 15);
    lsb(size, 15);
    pos += size;
  }
  literals(inner.length);
  if (count > 0) out.push(current << (8 - count));
  return new Uint8Array(out);
}

describe("WP-20 round 3 regressions", () => {
  it("H1: Guitar Pro 7 display entries (PartConfiguration, LayoutConfiguration, BinaryStylesheet) are not read", () => {
    const hostile = new Uint8Array([0x7f, 0xff, 0xff, 0xff]);
    for (const entry of ["PartConfiguration", "LayoutConfiguration", "BinaryStylesheet"]) {
      const { value, ms } = elapsed(() => importScore(gp7("\\title x\n.\n3.3.4 3.4.4 | 3.5.4", undefined, { [entry]: hostile }), { filename: "a.gp" }));
      expect(firstTrack(expectOk(value).score).bars).toHaveLength(2);
      expect(ms).toBeLessThan(1000);
    }
  });

  it("H2: a GPIF chord diagram's string count and fret string are checked before alphaTab builds the tree", () => {
    const withDiagram = (attrs: string, fret = ""): Uint8Array =>
      gp7("\\title x\n.\n3.3.4", (g) => g.replace("</GPIF>", `<Diagram ${attrs}>${fret}</Diagram></GPIF>`));
    const { value, ms } = elapsed(() => importScore(withDiagram('stringCount="2000000000" fretCount="5"'), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("16-string cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(withDiagram('stringCount="6"', '<Fret string="-1000" fret="1"/>'), { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(withDiagram('stringCount="6"', '<Fret string="2" fret="1"/>'), { filename: "a.gp" }).ok).toBe(true);
    // A stave tuning wider than 16 strings, and more than 16 lyric lines, are refused too.
    const wide = gp7("\\title x\n.\n3.3.4", (g) => g.replace(/<Pitches>[^<]*<\/Pitches>/, `<Pitches>${Array<string>(1000).fill("40").join(" ")}</Pitches>`));
    expect(importScore(wide, { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("strings") });
    const lyrics = gp7("\\title x\n.\n3.3.4", (g) => g.replace("</Track>", `<Lyrics>${"<Line><Text>a</Text><Offset>0</Offset></Line>".repeat(17)}</Lyrics></Track>`));
    expect(importScore(lyrics, { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("lyric") });
  });

  it("H3: MusicXML frame-strings and frame-note strings above 16 are too-complex", () => {
    const frame = (strings: number, string: number): string =>
      mxOne(`<harmony><root><root-step>C</root-step></root><kind>major</kind><frame><frame-strings>${strings}</frame-strings><frame-frets>4</frame-frets><frame-note><string>${string}</string><fret>1</fret></frame-note></frame></harmony>${MX_NOTE}`);
    const { value, ms } = elapsed(() => importScore(bytesOf(frame(300_000_000, 1)), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(1000);
    expect(importScore(bytesOf(frame(6, 300_000_000)), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(bytesOf(frame(6, 1)), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("H4: MusicXML staff-lines above 16 are too-complex", () => {
    const { value, ms } = elapsed(() =>
      importScore(bytesOf(mxOne(MX_NOTE, "<staff-details><staff-lines>300000000</staff-lines></staff-details>")), { filename: "a.musicxml" }),
    );
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("staff-lines") });
    expect(ms).toBeLessThan(1000);
  });

  it("H5: a MusicXML staff-tuning line outside 1 to the staff lines is too-complex", () => {
    const tuning = (line: number): string =>
      mxOne(MX_NOTE, `<staff-details><staff-lines>6</staff-lines><staff-tuning line="${line}"><tuning-step>E</tuning-step><tuning-octave>2</tuning-octave></staff-tuning></staff-details>`);
    for (const line of [-2_000_000_000, 0, 7, 2_000_000_000]) {
      const { value, ms } = elapsed(() => importScore(bytesOf(tuning(line)), { filename: "a.musicxml" }));
      expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("staff-tuning") });
      expect(ms).toBeLessThan(1000);
    }
    expect(importScore(bytesOf(tuning(6)), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("H6: more than 64 distinct voices in a MusicXML part is too-complex", () => {
    const voices = (count: number): string => {
      let body = "";
      for (let v = 1; v <= count; v++) body += `<note><rest/><duration>1</duration><voice>${v}</voice></note><backup><duration>1</duration></backup>`;
      return mxOne(body);
    };
    const { value, ms } = elapsed(() => importScore(bytesOf(voices(5_000)), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("voice cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(bytesOf(voices(64)), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("H7: MusicXML span starts and the notes they cover are capped", () => {
    const wedges = (starts: number, notes: number): string =>
      mxOne('<direction><direction-type><wedge type="crescendo"/></direction-type></direction>'.repeat(starts) + "<note><rest/><duration>1</duration></note>".repeat(notes));
    const { value, ms } = elapsed(() => importScore(bytesOf(wedges(2_001, 1)), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("span") });
    expect(ms).toBeLessThan(1000);
    // 1,100 open spans over 20,000 notes: 22 M span-notes, in under 1 MB.
    expect(importScore(bytesOf(wedges(1_100, 20_000)), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(bytesOf(wedges(100, 100)), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("H8: MusicXML grace notes are capped at 4,096, and at 64 in a row", () => {
    const grace = "<note><grace/><pitch><step>D</step><octave>4</octave></pitch></note>";
    const { value, ms } = elapsed(() => importScore(bytesOf(mxOne(grace.repeat(65) + MX_NOTE)), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("in a row") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(bytesOf(mxOne((grace.repeat(64) + MX_NOTE).repeat(65))), { filename: "a.musicxml" })).toMatchObject({
      ok: false,
      reason: "too-complex",
      message: expect.stringContaining("4096 grace notes"),
    });
    expect(importScore(bytesOf(mxOne((grace.repeat(8) + MX_NOTE).repeat(8))), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("H9: a GPX container whose sector walk is quadratic is refused, as BCFS and as BCFZ", () => {
    const payload = quadraticGpx(MB);
    const bcfs = new Uint8Array(4 + payload.length);
    bcfs.set([0x42, 0x43, 0x46, 0x53]);
    bcfs.set(payload, 4);
    const { value, ms } = elapsed(() => importScore(bcfs, { filename: "a.gpx" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("sector") });
    expect(ms).toBeLessThan(1000);
    // The same container compressed: 4 header bytes, then the payload (periodic from its second sector).
    const inner = new Uint8Array(4 + payload.length);
    inner.set([0x42, 0x43, 0x46, 0x53]);
    inner.set(payload, 4);
    const compressed = elapsed(() => importScore(bcfz(inner, 4 + 2 * 4096, 4096), { filename: "a.gpx" }));
    expect(compressed.value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("sector") });
    expect(compressed.ms).toBeLessThan(1000);
  });

  it("note-finishing walks: a hammer-on string far outside the stave, and one crowded beat before many rests", () => {
    for (const string of ["2000000000", "-2000000000"]) {
      const { value, ms } = elapsed(() => importScore(gp7(HAMMER_TEX, (g) => g.replace("<String>3</String>", `<String>${string}</String>`)), { filename: "a.gp" }));
      expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("walk cap") });
      expect(ms).toBeLessThan(1000);
    }
    // 64 hammer-on origins (the per-beat cap) walking 50,000 rests at 8 steps each: 25.6 M steps.
    const crowded = elapsed(() => importScore(gp7(HAMMER_TEX, (g) => crowdBeat(g, 64, 50_000)), { filename: "a.gp" }));
    expect(crowded.value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("walk cap") });
    expect(crowded.ms).toBeLessThan(1000);
    expect(importScore(gp7(HAMMER_TEX), { filename: "a.gp" }).ok).toBe(true);
    expect(importScore(gp7(HAMMER_TEX, (g) => crowdBeat(g, 10, 1_000)), { filename: "a.gp" }).ok).toBe(true);
  });

  it("L1: more Guitar Pro 3 to 5 notice lines than alphaTab's limit is too-complex", () => {
    const file = gp3(1, 1, 1);
    new DataView(file.buffer).setInt32(71, 1_001, true); // after the version and 8 information strings
    const { value, ms } = elapsed(() => importScore(file, { filename: "a.gp3" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("notice lines") });
    expect(ms).toBeLessThan(1000);
    new DataView(file.buffer).setInt32(71, 0, true);
    expect(importScore(file, { filename: "a.gp3" }).ok).toBe(true);
  });

  it("L2: a throwing clock is an import-timeout that names the clock, at the start or during conversion", () => {
    const text = "\\title x\n.\n3.3.4 | 3.3.4";
    const throwing = (): number => {
      throw new Error("no clock");
    };
    const { value, ms } = elapsed(() => importScore(bytesOf(text), { filename: "a.atex", clock: throwing }));
    expect(value).toMatchObject({ ok: false, reason: "import-timeout", message: expect.stringContaining("clock threw") });
    expect(ms).toBeLessThan(1000);
    let calls = 0;
    const later = (): number => {
      if (++calls > 1) throw new Error("no clock");
      return 0;
    };
    expect(importScore(bytesOf(text), { filename: "a.atex", clock: later })).toMatchObject({ ok: false, reason: "import-timeout", message: expect.stringContaining("clock threw") });
  });
});

/**
 * Review 4's F1 recipe: one part of `bars` measures whose last holds `voices` rests, voice k
 * written as "1" and 12 slots split by processing instructions, slot i holding U+00A0 when bit
 * i of k is set (distinct to alphaTab, which trims only four ASCII whitespace characters).
 */
function nbspVoices(voices: number, bars: number): string {
  const id = (k: number): string => {
    let s = "1";
    for (let i = 0; i < 12; i++) s += `${(k >> i) & 1 ? "<?a?> <?a?>" : "<?a?>"}1`;
    return s;
  };
  const parts = [
    '<?xml version="1.0"?><score-partwise version="3.1"><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>',
    '<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes></measure>',
  ];
  for (let b = 2; b < bars; b++) parts.push(`<measure number="${b}"/>`);
  parts.push(`<measure number="${bars}">`);
  for (let v = 0; v < voices; v++) parts.push(`<note><rest/><duration>0</duration><voice>${id(v)}</voice></note>`);
  parts.push("</measure></part></score-partwise>");
  return parts.join("");
}

/** The voice keys alphaTab's MusicXML importer settles on (each `<voice>`'s `innerText.trim()`, empty as "1"), read from its voice packing after a parse. */
function alphaTabVoiceKeys(xml: string): Set<string> {
  const importer = alphaTab.Environment.buildImporters().find((i) => i.name === "MusicXML");
  if (importer === undefined) throw new Error("alphaTab has no MusicXML importer");
  const level = alphaTab.Logger.logLevel;
  alphaTab.Logger.logLevel = alphaTab.LogLevel.None;
  try {
    importer.init(alphaTab.io.ByteBuffer.fromBuffer(bytesOf(xml)), new alphaTab.Settings());
    importer.readScore();
  } finally {
    alphaTab.Logger.logLevel = level;
  }
  const packing = (importer as unknown as { _staffVoicePacking: Map<unknown, { mapping: Map<string, number> }> })._staffVoicePacking;
  const keys = new Set<string>();
  for (const staff of packing.values()) for (const key of staff.mapping.keys()) keys.add(key);
  return keys;
}

/** The pre-scan's voice keys of part P1, all of which must be text keys (`v` and the key). */
function prescanVoiceKeys(xml: string): Set<string> {
  const keys = [...(scanMusicXml(xml).partVoices.get("P1") ?? [])];
  expect(keys.every((k) => k.startsWith("v"))).toBe(true);
  return new Set(keys.map((k) => k.slice(1)));
}

/** Pieces of `<voice>` text: digits, ASCII and Unicode spaces, markup alphaTab skips, CDATA, references that resolve and that do not. */
const VOICE_PIECES = [
  "1",
  "2",
  "10",
  "x",
  " ",
  "\t",
  "\n",
  "\r",
  "\u000b",
  "\u0085",
  " ",
  " ",
  "　",
  "﻿",
  "​",
  "<?a?>",
  "<?pi  ?>",
  "<!--c-->",
  "<!--   -->",
  "<![CDATA[]]>",
  "<![CDATA[ ]]>",
  "<![CDATA[ ]]>",
  "<![CDATA[1]]>",
  "<![CDATA[ 1 ]]>",
  "&#160;",
  "&#xA0;",
  "&#xa0;",
  "&#32;",
  "&#x20;",
  "&#9;",
  "&#49;",
  "&#x31;",
  "&#00049;",
  "&#0000000049;",
  "&#X31;",
  "&# 49;",
  "&#;",
  "&#x;",
  "&#1114112;",
  "&#xD800;",
  "&#0;",
  "&amp;",
  "&lt;",
  "&gt;",
  "&quot;",
  "&apos;",
  "&nbsp;",
  "& ",
  "&",
  "]]>",
  ">",
  "'",
  '"',
] as const;

/** A GPIF document of one drum-kit track: a stave tuning of `strings` entries and one beat of `notes` notes on string 99,999,999. */
function drumGpif(notes: number, strings: number): Uint8Array {
  const ids = Array.from({ length: notes }, (_, k) => k);
  const xml =
    `<GPIF><Score><Title>x</Title></Score><MasterTrack><Tracks>0</Tracks></MasterTrack><Tracks><Track id="0"><Name>t</Name>` +
    `<InstrumentSet><Type>drumKit</Type></InstrumentSet><Staves><Staff><Properties><Property name="Tuning"><Pitches>${Array<string>(strings).fill("0").join(" ")}</Pitches></Property></Properties></Staff></Staves></Track></Tracks>` +
    `<MasterBars><MasterBar><Time>4/4</Time><Bars>0</Bars></MasterBar></MasterBars><Bars><Bar id="0"><Voices>0</Voices></Bar></Bars><Voices><Voice id="0"><Beats>0</Beats></Voice></Voices>` +
    `<Beats><Beat id="0"><Rhythm ref="0"/><Notes>${ids.join(" ")}</Notes></Beat></Beats>` +
    `<Notes>${ids.map((k) => `<Note id="${k}"><Properties><Property name="String"><String>99999999</String></Property></Properties></Note>`).join("")}</Notes>` +
    `<Rhythms><Rhythm id="0"><NoteValue>Quarter</NoteValue></Rhythm></Rhythms></GPIF>`;
  return zip([{ name: "Content/score.gpif", data: bytesOf(xml), deflate: true }]);
}

/** A GPIF document of one drum-kit track listing `articulations` articulations, and one beat of 8 notes naming the last. */
function articulationGpif(articulations: number): Uint8Array {
  const listed = Array.from({ length: articulations }, (_, a) => `<Articulation><InputMidiNumbers>${a}</InputMidiNumbers></Articulation>`).join("");
  const ids = Array.from({ length: 8 }, (_, k) => k);
  const xml =
    `<GPIF><Score><Title>x</Title></Score><MasterTrack><Tracks>0</Tracks></MasterTrack><Tracks><Track id="0"><Name>t</Name>` +
    `<InstrumentSet><Type>drumKit</Type><Elements><Element><Name>e</Name><Articulations>${listed}</Articulations></Element></Elements></InstrumentSet></Track></Tracks>` +
    `<MasterBars><MasterBar><Time>4/4</Time><Bars>0</Bars></MasterBar></MasterBars><Bars><Bar id="0"><Voices>0</Voices></Bar></Bars><Voices><Voice id="0"><Beats>0</Beats></Voice></Voices>` +
    `<Beats><Beat id="0"><Rhythm ref="0"/><Notes>${ids.join(" ")}</Notes></Beat></Beats>` +
    `<Notes>${ids.map((k) => `<Note id="${k}"><InstrumentArticulation>${articulations - 1}</InstrumentArticulation></Note>`).join("")}</Notes>` +
    `<Rhythms><Rhythm id="0"><NoteValue>Quarter</NoteValue></Rhythm></Rhythms></GPIF>`;
  return zip([{ name: "Content/score.gpif", data: bytesOf(xml), deflate: true }]);
}

/** A `BCFS` GPX container holding one file entry, `score.gpif`, in whole 4,096-byte sectors from sector 2. */
function gpxOf(gpif: Uint8Array): Uint8Array {
  const sectors = Math.ceil(gpif.length / 4096);
  const file = new Uint8Array(4 + 4096 * (2 + sectors));
  file.set([0x42, 0x43, 0x46, 0x53]);
  const view = new DataView(file.buffer);
  const entry = 4 + 4096;
  view.setInt32(entry, 2, true);
  file.set(bytesOf("score.gpif"), entry + 4);
  view.setInt32(entry + 140, gpif.length, true);
  for (let s = 0; s < sectors; s++) view.setInt32(entry + 148 + 4 * s, 2 + s, true);
  file.set(gpif, 4 + 4096 * 2);
  return file;
}

describe("WP-20 round 4 regressions", () => {
  it("F1: the MusicXML pre-scan keys voices exactly as alphaTab does (differential over spaces, markup alphaTab skips, CDATA, references)", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.array(fc.constantFrom(...VOICE_PIECES), { maxLength: 8 }).map((pieces) => pieces.join("")),
          { minLength: 1, maxLength: 6 },
        ),
        (texts) => {
          const xml = mxOne(texts.map((t) => `<note><rest/><duration>1</duration><voice>${t}</voice></note><backup><duration>1</duration></backup>`).join(""));
          expect(prescanVoiceKeys(xml)).toEqual(alphaTabVoiceKeys(xml));
        },
      ),
      fcParams,
    );
  });

  it("F1: voices distinct only by U+00A0 between processing instructions are distinct to the pre-scan (the review's recipe)", () => {
    const { value, ms } = elapsed(() => importScore(bytesOf(nbspVoices(3_000, 5_000)), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("voice cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(bytesOf(nbspVoices(65, 100)), { filename: "a.musicxml" })).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("voice cap") });
    expect(importScore(bytesOf(nbspVoices(64, 100)), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("L3: a voice written with a character reference is keyed as alphaTab decodes it, not counted as new", () => {
    const notes = Array.from({ length: 100 }, (_, i) => `<note><rest/><duration>1</duration><voice>${i % 2 === 0 ? "&#49;" : "1"}</voice></note>`).join("");
    expect(scanMusicXml(mxOne(notes)).voices).toBe(1);
    expect(importScore(bytesOf(mxOne(notes)), { filename: "a.musicxml" }).ok).toBe(true);
  });

  it("M2: with the MusicXML pre-scan switched off, the guard alone stops alphaTab's voice splicing", async () => {
    vi.resetModules();
    vi.doMock("../src/limits.js", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), prescanMusicXml: () => null }));
    try {
      const unchecked = await import("../src/index.js");
      // 65 distinct voices pass only because the pre-scan is off: one per note plus none.
      expect(unchecked.importScore(bytesOf(nbspVoices(65, 10)), { filename: "a.musicxml" }).ok).toBe(true);
      expect(unchecked.importScore(bytesOf(nbspVoices(200, 10)), { filename: "a.musicxml" })).toMatchObject({
        ok: false,
        reason: "too-complex",
        message: expect.stringContaining("more than 65 voices"),
      });
      const recipe = elapsed(() => unchecked.importScore(bytesOf(nbspVoices(3_000, 5_000)), { filename: "a.musicxml" }));
      expect(recipe.value).toMatchObject({ ok: false, reason: "too-complex" });
      expect(recipe.ms).toBeLessThan(1000);
    } finally {
      vi.doUnmock("../src/limits.js");
      vi.resetModules();
    }
  });

  it("F2: a GPIF beat listing more than 64 notes is refused before alphaTab parses (50,000 in a Guitar Pro 6 file)", () => {
    const gp6 = (g: string): string => g.replace(/<GPIF[^>]*>/, (open) => `${open}<GPVersion>6</GPVersion>`);
    const { value, ms } = elapsed(() => importScore(gp7(HAMMER_TEX, (g) => crowdBeat(gp6(g), 50_000, 0)), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("per-beat note cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(gp7(HAMMER_TEX, (g) => crowdBeat(gp6(g), MAX_NOTES_PER_BEAT + 1, 0)), { filename: "a.gp" })).toMatchObject({
      ok: false,
      reason: "too-complex",
      message: expect.stringContaining("per-beat note cap"),
    });
    expect(importScore(gp7(HAMMER_TEX, (g) => crowdBeat(gp6(g), MAX_NOTES_PER_BEAT, 0)), { filename: "a.gp" }).ok).toBe(true);
  });

  it("the guard caps the notes alphaTab adds to one beat in every format (an alphaTex chord)", () => {
    const chord = (n: number): Uint8Array => bytesOf(`\\title x\n.\n(${Array.from({ length: n }, (_, i) => `${i % 20}.${(i % 6) + 1}`).join(" ")}).4`);
    expect(importScore(chord(MAX_NOTES_PER_BEAT + 1), { filename: "a.atex" })).toMatchObject({
      ok: false,
      reason: "too-complex",
      message: expect.stringContaining("per-beat note cap"),
    });
    expect(importScore(chord(MAX_NOTES_PER_BEAT), { filename: "a.atex" }).ok).toBe(true);
  });

  it("F3: a GPIF tuning of more than 16 strings is refused before alphaTab parses (a 60,000-note percussion beat)", () => {
    const { value, ms } = elapsed(() => importScore(drumGpif(60_000, 60_010), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("16-string cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(drumGpif(8, 17), { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("16-string cap") });
    expect(importScore(drumGpif(8, 16), { filename: "a.gp" }).ok).toBe(true);
  });

  it("a GPIF track listing more than 256 percussion articulations is refused (alphaTab scans the list for every note)", () => {
    const { value, ms } = elapsed(() => importScore(articulationGpif(40_000), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("articulation cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(articulationGpif(MAX_GPIF_TRACK_ARTICULATIONS + 1), { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(articulationGpif(MAX_GPIF_TRACK_ARTICULATIONS), { filename: "a.gp" }).ok).toBe(true);
  });

  it("L1: a BCFZ container is parsed from the replayed decompression and imports as alphaTab's own decompression does", () => {
    const settings = new alphaTab.Settings();
    const exported = unzip(new alphaTab.exporter.Gp7Exporter().export(alphaTab.importer.ScoreLoader.loadAlphaTex(HAMMER_TEX, settings), settings));
    const gpif = exported.find((e) => e.name.endsWith("score.gpif"));
    if (gpif === undefined) throw new Error("the export has no score.gpif");
    const plain = gpxOf(gpif.data);
    const compressed = bcfz(plain, plain.length, 4096);
    const importer = alphaTab.Environment.buildImporters().find((i) => i.name === "Guitar Pro 6");
    if (importer === undefined) throw new Error("alphaTab has no GPX importer");
    importer.init(alphaTab.io.ByteBuffer.fromBuffer(compressed), new alphaTab.Settings());
    const reference = importModel(importer.readScore(), "gpx", { filename: "a.gpx" });
    expect(reference.ok).toBe(true);
    expect(importScore(compressed, { filename: "a.gpx" })).toEqual(reference);
    expect(importScore(plain, { filename: "a.gpx" })).toEqual(reference);
    // Where the replay stops (output shorter than its 4-byte header), alphaTab would throw: refused without it.
    expect(importScore(bcfz(new Uint8Array([1, 2]), 2, 1), { filename: "a.gpx" })).toMatchObject({ ok: false, reason: "corrupt-file" });
  });
});

/** The skeleton of a one-track GPIF: `track` inside the track, master bars, bars and voices for `beatLists` (one bar each), then `rest`. */
function gpifDocument(track: string, beatLists: readonly string[], rest: string): string {
  return (
    `<GPIF><Score><Title>x</Title></Score><MasterTrack><Tracks>0</Tracks></MasterTrack><Tracks><Track id="0"><Name>t</Name>${track}</Track></Tracks>` +
    `<MasterBars>${beatLists.map((_, b) => `<MasterBar><Time>4/4</Time><Bars>${b}</Bars></MasterBar>`).join("")}</MasterBars>` +
    `<Bars>${beatLists.map((_, b) => `<Bar id="${b}"><Voices>${b}</Voices></Bar>`).join("")}</Bars>` +
    `<Voices>${beatLists.map((list, b) => `<Voice id="${b}"><Beats>${list}</Beats></Voice>`).join("")}</Voices>${rest}` +
    `<Rhythms><Rhythm id="0"><NoteValue>Quarter</NoteValue></Rhythm></Rhythms></GPIF>`
  );
}

const gpifZip = (xml: string): Uint8Array => zip([{ name: "Content/score.gpif", data: bytesOf(xml), deflate: true }]);

/**
 * A drum-kit GPIF: one element named `name` with `articulations` articulations (input numbers
 * from `id`, output numbers 30 up), listed under `Articulations`, or under the element's
 * `Name` (`underName`); `notes` notes, 64 a beat, note k naming articulation `target(k)`.
 */
function percussionGpif(o: { articulations: number; notes: number; name?: string; underName?: boolean; id?: (a: number) => number; target?: (k: number) => number }): Uint8Array {
  const listed = Array.from(
    { length: o.articulations },
    (_, a) => `<Articulation><InputMidiNumbers>${o.id?.(a) ?? a}</InputMidiNumbers><OutputMidiNumber>${30 + (a % 60)}</OutputMidiNumber></Articulation>`,
  ).join("");
  const name = o.name ?? "e";
  const element = o.underName ? `<Element><Name>${name}${listed}</Name></Element>` : `<Element><Name>${name}</Name><Articulations>${listed}</Articulations></Element>`;
  const beats = Math.ceil(o.notes / 64);
  const beatXml = Array.from({ length: beats }, (_, b) => {
    const ids = Array.from({ length: Math.min(64, o.notes - 64 * b) }, (_, k) => 64 * b + k);
    return `<Beat id="${b}"><Rhythm ref="0"/><Notes>${ids.join(" ")}</Notes></Beat>`;
  }).join("");
  const noteXml = Array.from({ length: o.notes }, (_, k) => `<Note id="${k}"><InstrumentArticulation>${o.target?.(k) ?? o.articulations - 1}</InstrumentArticulation></Note>`).join("");
  const list = Array.from({ length: beats }, (_, b) => b).join(" ");
  return gpifZip(gpifDocument(`<InstrumentSet><Type>drumKit</Type><Elements>${element}</Elements></InstrumentSet>`, [list], `<Beats>${beatXml}</Beats><Notes>${noteXml}</Notes>`));
}

/**
 * A GPIF whose `definitions` beats each hold `whammies` `<Whammy>` elements (varied values, so
 * the zip ratio stays low) and one note, referenced `references` times in all over 100 bars in
 * a varied order: alphaTab copies a definition's whammy points for every reference.
 */
function whammyGpif(definitions: number, whammies: number, references: number): Uint8Array {
  let seed = 1;
  const next = (m: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % m;
  };
  const beatXml = Array.from({ length: definitions }, (_, d) => {
    const w = Array.from({ length: whammies }, () => `<Whammy originValue="${next(100)}" destinationOffset="${next(100)}"/>`).join("");
    return `<Beat id="${d}"><Rhythm ref="0"/><Notes>${d}</Notes>${w}</Beat>`;
  }).join("");
  const noteXml = Array.from({ length: definitions }, (_, d) => `<Note id="${d}"><Properties><Property name="String"><String>${d % 6}</String></Property><Property name="Fret"><Fret>${d % 12}</Fret></Property></Properties></Note>`).join("");
  const perBar = Math.ceil(references / 100);
  const lists = Array.from({ length: 100 }, (_, b) => Array.from({ length: Math.max(0, Math.min(perBar, references - b * perBar)) }, () => next(definitions)).join(" "));
  return gpifZip(gpifDocument("", lists, `<Beats>${beatXml}</Beats><Notes>${noteXml}</Notes>`));
}

/** One MusicXML measure of `notes` bare notes, the first `lines` / 50 carrying 50 `wavy-line` starts each and the last as many the stops (review 5's H4 recipe). */
function wavyLines(notes: number, lines: number): string {
  const marks = (type: string, from: number, count: number): string =>
    `<notations><ornaments>${Array.from({ length: count }, (_, k) => `<wavy-line type="${type}" number="${from + k}"/>`).join("")}</ornaments></notations>`;
  const carriers = Math.ceil(lines / 50);
  let body = "";
  for (let i = 0; i < notes; i++) {
    let n = "";
    if (i < carriers) n += marks("start", i * 50, Math.min(50, lines - i * 50));
    const j = i - (notes - carriers);
    if (j >= 0) n += marks("stop", j * 50, Math.min(50, lines - j * 50));
    body += `<note><pitch><step>C</step><octave>4</octave></pitch>${n}</note>`;
  }
  return mxOne(body);
}

/** What alphaTab's own importer of `name` builds from `bytes`, unguarded, converted as `importScore` converts it. */
function unguardedImport(name: string, bytes: Uint8Array, format: "gp" | "musicxml", filename: string): ReturnType<typeof importModel> {
  const importer = alphaTab.Environment.buildImporters().find((i) => i.name === name);
  if (importer === undefined) throw new Error(`alphaTab has no ${name} importer`);
  importer.init(alphaTab.io.ByteBuffer.fromBuffer(bytes), new alphaTab.Settings());
  return importModel(importer.readScore(), format, { filename });
}

/** Runs `body` with the named pre-scan of `../src/limits.js` switched off, against a fresh copy of the package. */
async function withoutPrescan(name: "prescanGpif" | "prescanMusicXml", body: (unchecked: typeof import("../src/index.js")) => void): Promise<void> {
  vi.resetModules();
  vi.doMock("../src/limits.js", async (importOriginal) => ({ ...(await importOriginal<Record<string, unknown>>()), [name]: () => null }));
  try {
    body(await import("../src/index.js"));
  } finally {
    vi.doUnmock("../src/limits.js");
    vi.resetModules();
  }
}

describe("WP-20 round 5 regressions", () => {
  it("H1: articulations listed under an element's Name count against the 256 cap, and such a Name is refused (review 5's 3,000 x 3,000 recipe)", () => {
    const { value, ms } = elapsed(() => importScore(percussionGpif({ articulations: 3_000, notes: 3_000, underName: true }), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("articulation cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(percussionGpif({ articulations: MAX_GPIF_TRACK_ARTICULATIONS + 1, notes: 8, underName: true }), { filename: "a.gp" })).toMatchObject({
      ok: false,
      reason: "too-complex",
      message: expect.stringContaining("articulation cap"),
    });
    // Within the count, a Name holding child elements is still refused: alphaTab folds their text into every lookup key.
    expect(importScore(percussionGpif({ articulations: 4, notes: 8, underName: true }), { filename: "a.gp" })).toMatchObject({
      ok: false,
      reason: "too-complex",
      message: expect.stringContaining("percussion name holds child elements"),
    });
  });

  it("H2: a percussion element or articulation name longer than 256 characters is refused; 256 imports", () => {
    const { value, ms } = elapsed(() => importScore(percussionGpif({ articulations: 256, notes: 3_000, name: "n".repeat(1_000_000) }), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("identifier cap") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(percussionGpif({ articulations: 8, notes: 8, name: "n".repeat(MAX_IDENTIFIER_CHARS + 1) }), { filename: "a.gp" })).toMatchObject({
      ok: false,
      message: expect.stringContaining("identifier cap"),
    });
    expect(importScore(percussionGpif({ articulations: 8, notes: 8, name: "n".repeat(MAX_IDENTIFIER_CHARS) }), { filename: "a.gp" }).ok).toBe(true);
    const longArticulation = gpifZip(
      gpifDocument(`<InstrumentSet><Type>drumKit</Type><Elements><Element><Name>e</Name><Articulations><Articulation><Name>${"a".repeat(MAX_IDENTIFIER_CHARS + 1)}</Name></Articulation></Articulations></Element></Elements></InstrumentSet>`, ["0"], `<Beats><Beat id="0"><Rhythm ref="0"/></Beat></Beats><Notes></Notes>`),
    );
    expect(importScore(longArticulation, { filename: "a.gp" })).toMatchObject({ ok: false, message: expect.stringContaining("identifier cap") });
  });

  it("H1/H2: the guard's indexed articulation lookup gives alphaTab's own indexes (duplicate keys, ids past the list)", () => {
    // Articulation ids repeat every 5 (equal keys), notes name every listed index and some past the list (alphaTab's built-in table).
    const bytes = percussionGpif({ articulations: 40, notes: 300, id: (a) => 35 + (a % 5), target: (k) => (k * 7) % 60 });
    const reference = unguardedImport("Guitar Pro 7-8", bytes, "gp", "a.gp");
    expect(reference.ok).toBe(true);
    expect(importScore(bytes, { filename: "a.gp" })).toEqual(reference);
  });

  it("H1/H2: with the GPIF pre-scan off, the guard alone bounds the articulation lookup (both recipes, and 256 x 60,000 imports)", async () => {
    await withoutPrescan("prescanGpif", (unchecked) => {
      for (const bytes of [
        percussionGpif({ articulations: 3_000, notes: 3_000, underName: true }),
        percussionGpif({ articulations: 256, notes: 3_000, name: "n".repeat(1_000_000) }),
      ]) {
        const { value, ms } = elapsed(() => unchecked.importScore(bytes, { filename: "a.gp" }));
        expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("key cap") });
        expect(ms).toBeLessThan(1000);
      }
      // Keys at the name cap, every note naming the last of 256 entries: linear, not entries x notes.
      const { value, ms } = elapsed(() => unchecked.importScore(percussionGpif({ articulations: 256, notes: 60_000, name: "n".repeat(MAX_IDENTIFIER_CHARS) }), { filename: "a.gp" }));
      expect(value.ok).toBe(true);
      expect(ms).toBeLessThan(2000);
    });
  });

  it("H3: more than 8 Whammy elements in a GPIF beat is refused before alphaTab parses (review 5's 50,000 x 400 recipe)", () => {
    const { value, ms } = elapsed(() => importScore(whammyGpif(1, 50_000, 400), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("<Whammy> children") });
    expect(ms).toBeLessThan(1000);
    expect(importScore(whammyGpif(4, MAX_GPIF_WHAMMY_PER_BEAT + 1, 10), { filename: "a.gp" })).toMatchObject({ ok: false, reason: "too-complex" });
    expect(importScore(whammyGpif(4, MAX_GPIF_WHAMMY_PER_BEAT, 10), { filename: "a.gp" }).ok).toBe(true);
  });

  it("H3/(c): the guard counts bend and whammy points as alphaTab copies them per reference, at most 2,000,000 in a file", () => {
    // 1,000 definitions of 8 whammies (32 points) referenced 70,000 times: 2.24 M points once copied.
    const { value, ms } = elapsed(() => importScore(whammyGpif(1_000, 8, 70_000), { filename: "a.gp" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining(`${MAX_BEND_POINTS} bend and whammy points`) });
    expect(ms).toBeLessThan(2000);
    expect(importScore(whammyGpif(1_000, 8, 60_000), { filename: "a.gp" }).ok).toBe(true);
  });

  it("H3/(c): one note may carry at most 256 bend points (alphaTex repeats its 60-point bend effect)", () => {
    const bend = `b (${Array.from({ length: 60 }, (_, i) => i % 12).join(" ")})`;
    const tex = (effects: number): Uint8Array => bytesOf(`\\title x\n.\n3.3 {${Array<string>(effects).fill(bend).join(" ")}} 3.3`);
    expect(importScore(tex(5), { filename: "a.atex" })).toMatchObject({
      ok: false,
      reason: "too-complex",
      message: expect.stringContaining(`more than ${MAX_BEND_POINTS_PER_OBJECT} bend or whammy points to one note`),
    });
    expect(importScore(tex(4), { filename: "a.atex" }).ok).toBe(true);
  });

  it("H4: MusicXML wavy lines count as spans and a measure holds at most 8,192 notes (review 5's 9,000-note, 4,500-line recipe)", () => {
    const { value, ms } = elapsed(() => importScore(bytesOf(wavyLines(9_000, 4_500)), { filename: "a.musicxml" }));
    expect(value).toMatchObject({ ok: false, reason: "too-complex" });
    expect(ms).toBeLessThan(1000);
    expect(prescanMusicXml(wavyLines(100, 2_001))).toMatchObject({ reason: "too-complex", message: expect.stringContaining("span cap") });
    expect(prescanMusicXml(wavyLines(100, 2_000))).toBeNull();
  });

  it("H4: with the MusicXML pre-scan off, the guard bounds the link pass (the 9,000 x 4,500 recipe stops at the link-walk cap)", async () => {
    await withoutPrescan("prescanMusicXml", (unchecked) => {
      const { value, ms } = elapsed(() => unchecked.importScore(bytesOf(wavyLines(9_000, 4_500)), { filename: "a.musicxml" }));
      expect(value).toMatchObject({ ok: false, reason: "too-complex", message: expect.stringContaining("link-walk cap") });
      // Guard-only path: about 0.15 s plain, 1.1 s under coverage instrumentation.
      expect(ms).toBeLessThan(3000);
    });
  });

  it("H4: the guard's link pass gives alphaTab's own result (ties, slurs, slides, hammer-ons, graces, wavy lines over voices and bars)", () => {
    const n = (pitch: string, extra = "", voice = 1): string =>
      `<note>${extra.includes("<grace") ? "<grace/>" : ""}<pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch>${extra.includes("<grace") ? "" : "<duration>1</duration>"}<voice>${voice}</voice>${extra.replace("<grace/>", "")}</note>`;
    const m1 =
      n("C4", '<notations><tied type="start"/><ornaments><trill-mark/><wavy-line type="start" number="1"/></ornaments></notations>') +
      n("C4", '<notations><tied type="stop"/><slur type="start"/></notations>') +
      n("E4", '<grace/><notations><slide type="start"/></notations>') +
      n("G4", '<notations><slur type="stop"/><slide type="stop"/></notations>') +
      n("A4", '<notations><ornaments><wavy-line type="start" number="2"/></ornaments></notations>') +
      `<backup><duration>4</duration></backup>` +
      n("C3", '<notations><ornaments><wavy-line type="start" number="3"/></ornaments></notations>', 2) +
      n("D3", "", 2) +
      n("E3", '<notations><ornaments><wavy-line type="stop" number="3"/></ornaments><glissando type="start"/></notations>', 2) +
      n("F3", '<notations><glissando type="stop"/><ornaments><wavy-line type="stop" number="9"/></ornaments></notations>', 2);
    const m2 =
      n("B4", '<notations><ornaments><wavy-line type="continue" number="1"/></ornaments></notations>') +
      n("C5", '<notations><ornaments><wavy-line type="stop" number="1"/></ornaments><slur type="stop"/></notations>') +
      n("D5", '<notations><slur type="start"/><technical><hammer-on type="start">H</hammer-on><string>2</string><fret>3</fret></technical></notations>') +
      n("E5", '<notations><slur type="stop"/><technical><hammer-on type="stop">H</hammer-on><string>2</string><fret>5</fret></technical><ornaments><wavy-line type="stop" number="2"/></ornaments></notations>');
    const xml =
      `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>` +
      `<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>${m1}</measure><measure number="2">${m2}</measure></part></score-partwise>`;
    const reference = unguardedImport("MusicXML", bytesOf(xml), "musicxml", "a.musicxml");
    expect(reference.ok).toBe(true);
    const vibratoNotes = reference.ok ? reference.value.score.tracks.flatMap((t) => trackNotes(t)).filter((note) => note.vibrato !== undefined).length : 0;
    expect(vibratoNotes).toBeGreaterThan(2);
    expect(importScore(bytesOf(xml), { filename: "a.musicxml" })).toEqual(reference);
  });

  it("(a) an element holding more than 1,024 children of one name is refused unless it is a listed container with its own cap", () => {
    const gpif = (extra: string): string => gpifDocument("", ["0"], `<Beats><Beat id="0"><Rhythm ref="0"/>${extra}</Beat></Beats><Notes></Notes>`);
    expect(prescanGpif(gpif(`<XProperties>${"<XProperty/>".repeat(MAX_SAME_CHILDREN + 1)}</XProperties>`))).toMatchObject({
      reason: "too-complex",
      message: expect.stringContaining(`more than ${MAX_SAME_CHILDREN} children of one name`),
    });
    expect(prescanGpif(gpif(`<XProperties>${"<XProperty/>".repeat(MAX_SAME_CHILDREN)}</XProperties>`))).toBeNull();
    // Interleaving names does not reset a count; a listed container (Beats) passes far beyond 1,024.
    expect(prescanGpif(gpif(`<XProperties>${"<XProperty/><Other/>".repeat(MAX_SAME_CHILDREN + 1)}</XProperties>`))).toMatchObject({ reason: "too-complex" });
    const manyBeats = gpifDocument("", [Array.from({ length: 2_000 }, (_, k) => k).join(" ")], `<Beats>${Array.from({ length: 2_000 }, (_, k) => `<Beat id="${k}"><Rhythm ref="0"/></Beat>`).join("")}</Beats><Notes></Notes>`);
    expect(prescanGpif(manyBeats)).toBeNull();
    // MusicXML: a measure's notes have their own cap; any other list the default.
    expect(prescanMusicXml(mxOne(MX_NOTE.repeat(MAX_MUSICXML_MEASURE_NOTES + 1)))).toMatchObject({ reason: "too-complex", message: expect.stringContaining("<note> children") });
    expect(prescanMusicXml(mxOne(MX_NOTE.repeat(MAX_MUSICXML_MEASURE_NOTES)))).toBeNull();
    const slurs = (count: number): string => mxOne(`<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><notations>${'<slur type="start"/>'.repeat(count)}</notations></note>`);
    expect(prescanMusicXml(slurs(MAX_SAME_CHILDREN + 1))).toMatchObject({ reason: "too-complex", message: expect.stringContaining("list cap") });
    expect(prescanMusicXml(slurs(MAX_SAME_CHILDREN))).toBeNull();
  });

  it("(b) a MusicXML id or number attribute longer than 256 characters is refused", () => {
    const withId = (id: string): string => mxOne(MX_NOTE).replaceAll('id="P1"', `id="${id}"`);
    expect(prescanMusicXml(withId("p".repeat(MAX_IDENTIFIER_CHARS + 1)))).toMatchObject({ reason: "too-complex", message: expect.stringContaining("identifier cap") });
    expect(prescanMusicXml(withId("p".repeat(MAX_IDENTIFIER_CHARS)))).toBeNull();
    const link = (number: string): string => mxOne(`<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><notations><slur type="start" number="${number}"/></notations></note>`);
    expect(prescanMusicXml(link("9".repeat(MAX_IDENTIFIER_CHARS + 1)))).toMatchObject({ reason: "too-complex", message: expect.stringContaining("identifier cap") });
    expect(prescanMusicXml(link("9".repeat(MAX_IDENTIFIER_CHARS)))).toBeNull();
  });

  it("L1: MusicXML part ids are keyed as alphaTab decodes them, so spellings of one id share the per-part caps", () => {
    const part = (id: string, voices: readonly number[]): string =>
      `<part id="${id}"><measure number="1">${voices.map((v) => `<note><rest/><duration>1</duration><voice>${v}</voice></note><backup><duration>1</duration></backup>`).join("")}</measure></part>`;
    const half = Array.from({ length: 40 }, (_, k) => k + 1);
    const other = Array.from({ length: 40 }, (_, k) => k + 41);
    const xml = `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>${part("P1", half)}${part("P&#49;", other)}</score-partwise>`;
    expect(scanMusicXml(xml).partVoices.size).toBe(1);
    expect(prescanMusicXml(xml)).toMatchObject({ reason: "too-complex", message: expect.stringContaining("voice cap") });
  });
});
