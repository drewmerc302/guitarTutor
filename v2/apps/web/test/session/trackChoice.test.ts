import type { ImportReport, ImportTrackSummary, Timeline } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { pickTrack, startOf, switchPoint, trackRows } from "../../src/session/trackChoice";

/** A track as the importer summarizes it; only what the rule reads. */
function track(id: string, name: string, over: Partial<ImportTrackSummary> = {}): ImportTrackSummary {
  return { id, name, strings: 6, tuning: [64, 59, 55, 50, 45, 40], capo: 0, isPercussion: false, noteCount: 100, confidence: { sequence: 1, timing: 1, articulation: 1 }, ...over } as ImportTrackSummary;
}
const report = (tracks: ImportTrackSummary[], defaultTrackId: string | null = null): Pick<ImportReport, "tracks" | "defaultTrackId"> => ({ tracks, defaultTrackId });

describe("the track a file opens on (UX-13a)", () => {
  it("step 1: the first track that is not percussion, has notes, has six strings and is not named as another part", () => {
    const r = report(
      [
        track("0", "Drums", { isPercussion: true }),
        track("1", "Empty guitar", { noteCount: 0 }),
        track("2", "Bass", { strings: 4 }),
        track("3", "Five-string", { strings: 5 }),
        track("4", "Lead Vocals"),
        track("5", "Rhythm guitar"),
        track("6", "Lead guitar"),
      ],
      "1",
    );
    expect(pickTrack(r)).toBe("5");
  });

  it("step 1 reads a name as another part whatever its case", () => {
    for (const name of ["VOCAL", "voice", "Vox", "BASS guitar", "Drum kit", "Percussion", "Keys", "Piano", "Hammond ORGAN", "Synth lead"]) {
      expect(pickTrack(report([track("0", name), track("1", "Guitar")])), name).toBe("1");
    }
  });

  it("goes by the sound of a track where its name says nothing, and by a name that says guitar whatever its sound", () => {
    const first = (...tracks: [name: string, program: number, strings?: number][]): string | null => pickTrack(report(tracks.map(([name, program, strings = 6], i) => track(String(i), name, { program, strings }))));
    expect(first(["A. Singer", 53], ["Track 2", 65], ["B. Player", 29], ["Guitar", 25])).toBe("2");
    expect(first(["Track 1", 40], ["Guitar 1", 80], ["Track 3", 25])).toBe("1");
    // Written on a guitar sound, but for a voice or a bass.
    expect(first(["Lead Vocals", 25], ["Fretless bass", 27, 4], ["Voix", 25], ["Track 4", 30])).toBe("3");
    expect(first(["Mandolin", 25], ["Five strings", 27, 5])).toBe("1");
    // Without a guitar: what is played like one, then what is not named as another part.
    expect(first(["Vocals", 53], ["Ukulele", 106, 4], ["Bass", 33, 4])).toBe("1");
    expect(first(["Vocals", 53], ["Oboe", 68])).toBe("1");
  });

  it("step 2: without such a track, the first one that is not percussion and has notes", () => {
    const r = report([track("0", "Drums", { isPercussion: true }), track("1", "Empty", { noteCount: 0 }), track("2", "Bass", { strings: 4 }), track("3", "Piano")], "1");
    expect(pickTrack(r)).toBe("2");
    // A six-string track named as another part is taken here, when nothing else has notes.
    expect(pickTrack(report([track("0", "Empty", { noteCount: 0 }), track("1", "Vocals")], "0"))).toBe("1");
  });

  it("step 3: without a track that has notes, the importer's default", () => {
    const r = report([track("0", "A", { noteCount: 0 }), track("1", "B", { noteCount: 0 }), track("2", "Drums", { isPercussion: true })], "1");
    expect(pickTrack(r)).toBe("1");
  });

  it("step 3: without a default, the first track", () => {
    expect(pickTrack(report([track("0", "Drums", { isPercussion: true }), track("1", "A", { noteCount: 0 })], null))).toBe("0");
    expect(pickTrack(report([], null))).toBeNull();
  });
});

describe("the list of tracks (UX-13a)", () => {
  const r = report([track("0", "Empty", { noteCount: 0 }), track("1", "Drums", { isPercussion: true }), track("2", "Lead guitar", { noteCount: 1204 }), track("3", "Bass", { strings: 4, noteCount: 1 })]);

  it("leaves percussion out, lists a track without notes last and cannot be chosen, and says each track in words", () => {
    const rows = trackRows(r, "2");
    expect(rows.map((x) => x.id)).toEqual(["2", "3", "0"]);
    expect(rows.map((x) => x.choosable)).toEqual([true, true, false]);
    expect(rows.map((x) => x.label)).toEqual(["Lead guitar, 6 strings, 1,204 notes", "Bass, 4 strings, 1 note", "Empty, 6 strings, No notes"]);
    expect(rows.map((x) => x.selected)).toEqual([true, false, false]);
    expect(rows[0]?.name).toBe("Lead guitar");
  });

  it("lets every track be chosen when none has notes, in the file's order", () => {
    const none = report([track("0", "A", { noteCount: 0 }), track("1", "B", { noteCount: 0 })]);
    const rows = trackRows(none, "0");
    expect(rows.map((x) => x.id)).toEqual(["0", "1"]);
    expect(rows.every((x) => x.choosable)).toBe(true);
  });
});

describe("where the piece goes on when the track changes (UX-13b)", () => {
  const bars = [0, 1, 2, 3].map((i) => ({ startTick: i * 960, endTick: (i + 1) * 960 }));

  it("keeps the point it was at", () => {
    expect(switchPoint(bars, 3840, 1500)).toBe(1500);
    expect(switchPoint(bars, 3840, 0)).toBe(0);
  });

  it("goes to the start of the last bar from a point past the end, or at it", () => {
    expect(switchPoint(bars, 3840, 3840)).toBe(2880);
    expect(switchPoint(bars, 3840, 99999)).toBe(2880);
  });

  it("starts from the beginning in a count-in, which has no point yet", () => {
    expect(switchPoint(bars, 3840, -480)).toBe(0);
  });

  it("is never before where the new track starts", () => {
    expect(switchPoint(bars, 3840, 500, 1920)).toBe(1920);
    expect(switchPoint(bars, 3840, -480, 1920)).toBe(1920);
    expect(switchPoint(bars, 3840, 1920, 1920)).toBe(1920);
    expect(switchPoint(bars, 3840, 2500, 1920)).toBe(2500);
  });
});

describe("where a piece starts", () => {
  const bars = [0, 1, 2, 3].map((i) => ({ startTick: i * 960, endTick: (i + 1) * 960 }));
  const at = (...ticks: number[]): number => startOf({ bars, events: ticks.map((tick) => ({ tick })) } as unknown as Timeline);

  it("is the first tick of the bar of the first note", () => {
    expect(at(2160, 3000)).toBe(1920);
    expect(at(1920)).toBe(1920);
    expect(at(1919)).toBe(960);
  });

  it("is tick 0 with a note in the first bar, or with no notes", () => {
    expect(at(480, 2000)).toBe(0);
    expect(at()).toBe(0);
  });
});
