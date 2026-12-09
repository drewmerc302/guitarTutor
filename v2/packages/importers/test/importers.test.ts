import { describe, expect, it } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import type { Bend, Note } from "@gt/contracts";
import { validate } from "@gt/score";
import { listFixtures, loadFixture, loadRealFixture, rng } from "@gt/testkit";
import { detectFormat, importScore } from "../src/index.js";
import {
  bytesOf,
  expectOk,
  firstTrack,
  fixtureBytes,
  fixtureGp7,
  importFixture,
  importTex,
  spyOnConsole,
  trackNotes,
} from "./helpers.js";

const fixtures = listFixtures();
const STANDARD = [64, 59, 55, 50, 45, 40];

function bentNotes(notes: Note[]): (Note & { bend: Bend })[] {
  return notes.filter((n): n is Note & { bend: Bend } => n.bend !== undefined);
}

function peak(bend: Bend): number {
  return Math.max(...bend.points.map((p) => p.semitones));
}

describe("fixtures", () => {
  it("has the fixture set to run over", () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(28);
  });

  it.each(fixtures)("IM-1 %s imports with zero error-level issues", (name) => {
    const { score, report } = importFixture(name);
    expect(report.format).toBe("alphatex");
    expect(score.source).toEqual({ kind: "file", format: "alphatex", filename: `${name}.atex` });
    expect(report.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(validate(score).filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("mapping", () => {
  it("IM-2 bend-full yields one bent note of kind 'bend' whose points end at 2.0 semitones", () => {
    const { score } = importFixture("bend-full");
    const bent = bentNotes(trackNotes(firstTrack(score)));
    expect(bent).toHaveLength(1);
    const [note] = bent;
    expect(note?.bend.kind).toBe("bend");
    expect(note?.bend.points.at(-1)?.semitones).toBe(2);
    expect(note?.bend.points).toEqual([
      { at: 0, semitones: 0 },
      { at: 0.5, semitones: 2 },
      { at: 1, semitones: 2 },
    ]);
    expect(note).toMatchObject({ string: 3, fret: 9, midi: 64 });
  });

  it("IM-3 a note written on the high e string in alphaTex arrives as string 1", () => {
    const { score } = importTex(['\\tuning (E4 B3 G3 D3 A2 E2)', "5.1.2 3.6.2"].join("\n"));
    const notes = trackNotes(firstTrack(score));
    expect(notes.map((n) => [n.string, n.fret, n.midi])).toEqual([
      [1, 5, 69],
      [6, 3, 43],
    ]);
  });

  it("IM-4 drop-d-capo2 reports tuning [64,59,55,50,45,38] and capo 2", () => {
    const { score, report } = importFixture("drop-d-capo2");
    expect(report.tracks[0]?.tuning).toEqual([64, 59, 55, 50, 45, 38]);
    expect(report.tracks[0]?.capo).toBe(2);
    expect(firstTrack(score).instrument).toEqual({ tuning: [64, 59, 55, 50, 45, 38], capo: 2, frets: 22 });
  });

  it("IM-5 the seven-string fixture reports 7 strings", () => {
    const { score, report } = importFixture("seven-string");
    expect(report.tracks[0]?.strings).toBe(7);
    expect(report.tracks[0]?.tuning).toEqual([64, 59, 55, 50, 45, 40, 35]);
    expect(firstTrack(score).instrument.tuning).toHaveLength(7);
  });
});

describe("format detection", () => {
  it("IM-6 random bytes return {ok: false} with code unrecognised-format", () => {
    const r = rng(6);
    const bytes = Uint8Array.from({ length: 4096 }, () => r.int(0, 255));
    expect(detectFormat(bytes)).toMatchObject({ ok: false, reason: "unrecognised-format" });
    expect(importScore(bytes, {})).toMatchObject({ ok: false, reason: "unrecognised-format" });
  });
});

const NOTATION_ONLY_XML = `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="3.1">
  <work><work-title>Four notes</work-title></work>
  <part-list><score-part id="P1"><part-name>Melody</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes>
        <divisions>1</divisions>
        <key><fifths>0</fifths></key>
        <time><beats>4</beats><beat-type>4</beat-type></time>
        <clef><sign>G</sign><line>2</line></clef>
      </attributes>
      <note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><pitch><step>B</step><octave>3</octave></pitch><duration>1</duration><type>quarter</type></note>
    </measure>
  </part>
</score-partwise>
`;

describe("notation-only MusicXML", () => {
  it("IM-7 a notation-only MusicXML track gets sequence <= 0.6 and a warning", () => {
    const { score, report } = expectOk(importScore(bytesOf(NOTATION_ONLY_XML), { filename: "melody.musicxml" }));
    expect(report.format).toBe("musicxml");
    const summary = report.tracks[0];
    expect(summary?.confidence.sequence).toBeLessThanOrEqual(0.6);
    expect(report.issues).toContainEqual(
      expect.objectContaining({ severity: "warn", code: "notation-only-track", where: expect.objectContaining({ track: summary?.id }) }),
    );
    // Strings were assigned: every note sits on the neck at its written pitch.
    const notes = trackNotes(firstTrack(score));
    expect(notes.map((n) => n.midi)).toEqual([64, 67, 69, 59]);
    expect(validate(score).filter((i) => i.severity === "error")).toEqual([]);
  });
});

describe("round trip", () => {
  it.each(fixtures)("IM-8 %s round-trips through alphaTab's alphaTex exporter", (name) => {
    const filename = `${name}.atex`;
    const first = importFixture(name);
    const settings = new alphaTab.Settings();
    const model = alphaTab.importer.ScoreLoader.loadAlphaTex(loadFixture(name).source, settings);
    const exported = new alphaTab.exporter.AlphaTexExporter().exportToString(model, settings);
    const second = expectOk(importScore(bytesOf(exported), { filename }));
    expect(second.score).toEqual(first.score);
  });
});

describe("report", () => {
  it.each(fixtures)("IM-9 %s: the report lists every track with name, string count, tuning and note count", (name) => {
    const { score, report } = importFixture(name);
    expect(report.tracks).toHaveLength(score.tracks.length);
    score.tracks.forEach((track, i) => {
      const summary = report.tracks[i];
      expect(summary).toMatchObject({
        id: track.id,
        name: track.name,
        strings: track.instrument.tuning.length,
        tuning: track.instrument.tuning,
        capo: track.instrument.capo,
        noteCount: trackNotes(track).length,
      });
    });
  });

  it("IM-9 bend-full: one track named Guitar, 6 strings, standard tuning, 6 notes", () => {
    const { report } = importFixture("bend-full");
    expect(report.tracks).toHaveLength(1);
    expect(report.tracks[0]).toMatchObject({ name: "Guitar", strings: 6, tuning: STANDARD, noteCount: 6, isPercussion: false });
    expect(report.defaultTrackId).toBe(report.tracks[0]?.id);
    expect(report.confidence).toEqual({ sequence: 1, timing: 1, articulation: 1 });
  });
});

describe("real Guitar Pro files", () => {
  for (const file of ["bends.gp5", "bends.gp"]) {
    const bytes = loadRealFixture(file);
    if (bytes === null) {
      it.todo(`IM-10 ${file}: half, full and one-and-a-half step bends import as 1.0, 2.0 and 3.0 semitones (file absent)`);
    } else {
      it(`IM-10 ${file}: half, full and one-and-a-half step bends import as 1.0, 2.0 and 3.0 semitones`, () => {
        const { score } = expectOk(importScore(bytes, { filename: file }));
        const peaks = bentNotes(trackNotes(firstTrack(score))).map((n) => peak(n.bend));
        expect(peaks).toEqual([1, 2, 3]);
      });
    }
  }
});

describe("bend guard", () => {
  it("IM-11 values 25, 50, 100 and 150 import as 0.5, 1.0, 2.0 and 3.0 semitones with one bend-units-rescaled issue", () => {
    const { score, report } = importTex(
      [
        "\\tuning (E4 B3 G3 D3 A2 E2)",
        "9.3{be bend (0 0 60 25)}.4 9.3{be bend (0 0 60 50)}.4 9.3{be bend (0 0 60 100)}.4 9.3{be bend (0 0 60 150)}.4",
      ].join("\n"),
    );
    const bends = bentNotes(trackNotes(firstTrack(score))).map((n) => n.bend);
    expect(bends.map(peak)).toEqual([0.5, 1, 2, 3]);
    for (const b of bends) expect(b.kind).toBe("bend");
    const rescaled = report.issues.filter((i) => i.code === "bend-units-rescaled");
    expect(rescaled).toHaveLength(1);
    expect(rescaled[0]?.severity).toBe("info");
  });
});

describe("corrupt files", () => {
  const consoleCalls = spyOnConsole();

  it("IM-13 a truncated file returns {ok: false, reason: 'corrupt-file'} and writes nothing to the console", () => {
    const whole = fixtureGp7("blues-12bar-bm");
    expect(importScore(whole, { filename: "blues.gp" }).ok).toBe(true);
    const truncated = whole.slice(0, Math.floor(whole.length / 2));
    const result = importScore(truncated, { filename: "blues.gp" });
    expect(result).toMatchObject({ ok: false, reason: "corrupt-file" });
    expect(consoleCalls()).toBe(0);
  });
});

describe("default track", () => {
  it("IM-14 a 4-string bass first and a 6-string guitar second proposes the guitar", () => {
    const { report } = importTex(
      [
        '\\title "Bass and guitar"',
        '\\track "Bass"',
        "\\staff {tabs}",
        "\\tuning (G2 D2 A1 E1)",
        "3.4.4 5.4.4 3.3.2 |",
        '\\track "Guitar"',
        "\\staff {tabs}",
        "\\tuning (E4 B3 G3 D3 A2 E2)",
        "3.6.4 5.6.4 3.5.2 |",
      ].join("\n"),
    );
    expect(report.tracks.map((t) => [t.name, t.strings])).toEqual([
      ["Bass", 4],
      ["Guitar", 6],
    ]);
    expect(report.defaultTrackId).toBe(report.tracks[1]?.id);
  });
});

describe("caps", () => {
  it("refuses files over the size cap before parsing", () => {
    expect(importScore(fixtureBytes("bend-full"), { filename: "x.atex", maxBytes: 10 })).toMatchObject({
      ok: false,
      reason: "file-too-large",
    });
  });

  it("refuses an import that runs past the time budget of the given clock", () => {
    let now = 0;
    const clock = (): number => (now += 3000);
    expect(importScore(fixtureBytes("bend-full"), { filename: "x.atex", clock })).toMatchObject({
      ok: false,
      reason: "import-timeout",
    });
    expect(importScore(fixtureBytes("bend-full"), { filename: "x.atex", clock: () => 0 }).ok).toBe(true);
  });
});
