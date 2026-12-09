/**
 * Direct tests for mapping rules the WP-20 conformance gate found covered only indirectly:
 * hammer-on versus pull-off, slide over hammer, grace timing (J17), percussion confidence,
 * and a meaningful console check for corrupt files (IM-13).
 */

import { describe, expect, it } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import { importScore } from "../src/index.js";
import { bytesOf, firstTrack, fixtureGp7, importTex, spyOnConsole } from "./helpers.js";

const STANDARD = "\\tuning (E4 B3 G3 D3 A2 E2)";

describe("legato links", () => {
  it("a hammer-pull origin is a hammer-on when the destination fret is the same or higher, a pull-off when lower", () => {
    const { score } = importTex(`${STANDARD}\n:8 3.3{h} 5.3 5.3{h} 3.3 3.3{h} 3.3 7.3 7.3 |`);
    const beats = firstTrack(score).bars[0]?.voices[0] ?? [];
    expect(beats.map((b) => b.notes[0]?.link)).toEqual(["hammer", undefined, "pull", undefined, "hammer", undefined, undefined, undefined]);
  });

  it("a legato slide wins over a hammer-on on the same note", () => {
    const { score } = importTex(`${STANDARD}\n:4 3.3{h sl} 5.3 3.3{h ss} 5.3 |`);
    const beats = firstTrack(score).bars[0]?.voices[0] ?? [];
    expect(beats.map((b) => b.notes[0]?.link)).toEqual(["slideLegato", undefined, "slideShift", undefined]);
  });
});

describe("grace timing (J17)", () => {
  it("a before-the-beat grace arrives at its main beat's tick with duration 0", () => {
    const { score } = importTex(`${STANDARD}\n:4 3.3{gr} 5.3 7.3 9.3 10.3 |`);
    const beats = firstTrack(score).bars[0]?.voices[0] ?? [];
    const [grace, main] = beats;
    expect(grace).toMatchObject({ grace: "before", duration: 0 });
    expect(main?.grace).toBeUndefined();
    expect(grace?.tick).toBe(main?.tick);
    expect(beats.slice(1).map((b) => [b.tick, b.duration])).toEqual([
      [0, 960],
      [960, 960],
      [1920, 960],
      [2880, 960],
    ]);
  });
});

describe("percussion", () => {
  it("a percussion track has confidence {sequence 0, timing 1, articulation 0} and is not the default track", () => {
    const { report } = importTex('\\track "Drums"\n\\instrument percussion\n\\articulation defaults\n:4 42 42 36 38 |');
    expect(report.tracks[0]).toMatchObject({ isPercussion: true, noteCount: 4 });
    expect(report.tracks[0]?.confidence).toEqual({ sequence: 0, timing: 1, articulation: 0 });
    expect(report.defaultTrackId).toBeNull();
  });
});

describe("IM-13 console check", () => {
  const consoleCalls = spyOnConsole();

  it("alphaTab does write to the console on the IM-13 truncated input when its logging is not silenced", () => {
    const whole = fixtureGp7("blues-12bar-bm");
    const truncated = whole.slice(0, Math.floor(whole.length / 2));
    expect(() => alphaTab.importer.ScoreLoader.loadScoreFromBytes(truncated, new alphaTab.Settings())).toThrow();
    expect(consoleCalls()).toBeGreaterThan(0);
  });

  it("a damaged GP7 that passes the zip checks reaches alphaTab, which would log, yet importScore writes nothing", () => {
    // The IM-13 truncated zip now stops at the central-directory check before alphaTab runs,
    // so this input (a complete zip whose score.gpif has no score, which makes alphaTab's
    // GP7 reader fail unexpectedly and log) keeps the silencing tested.
    const damaged = storedZip("Content/score.gpif", bytesOf("<GPIF></GPIF>"));
    expect(() => alphaTab.importer.ScoreLoader.loadScoreFromBytes(damaged, new alphaTab.Settings())).toThrow();
    const unsilenced = consoleCalls();
    expect(unsilenced).toBeGreaterThan(0);
    expect(importScore(damaged, { filename: "damaged.gp" })).toMatchObject({ ok: false, reason: "corrupt-file" });
    expect(consoleCalls()).toBe(unsilenced);
  });
});

/** A one-entry zip with the entry stored (method 0), per PKWARE APPNOTE 4.3. */
function storedZip(name: string, data: Uint8Array): Uint8Array {
  const nameBytes = bytesOf(name);
  const out = new Uint8Array(30 + nameBytes.length + data.length + 46 + nameBytes.length + 22);
  const view = new DataView(out.buffer);
  let p = 0;
  view.setUint32(p, 0x04034b50, true);
  view.setUint16(p + 4, 20, true);
  view.setUint32(p + 18, data.length, true);
  view.setUint32(p + 22, data.length, true);
  view.setUint16(p + 26, nameBytes.length, true);
  out.set(nameBytes, p + 30);
  out.set(data, p + 30 + nameBytes.length);
  const cdOffset = 30 + nameBytes.length + data.length;
  p = cdOffset;
  view.setUint32(p, 0x02014b50, true);
  view.setUint16(p + 4, 20, true);
  view.setUint16(p + 6, 20, true);
  view.setUint32(p + 20, data.length, true);
  view.setUint32(p + 24, data.length, true);
  view.setUint16(p + 28, nameBytes.length, true);
  out.set(nameBytes, p + 46);
  p += 46 + nameBytes.length;
  view.setUint32(p, 0x06054b50, true);
  view.setUint16(p + 8, 1, true);
  view.setUint16(p + 10, 1, true);
  view.setUint32(p + 12, 46 + nameBytes.length, true);
  view.setUint32(p + 16, cdOffset, true);
  return out;
}
