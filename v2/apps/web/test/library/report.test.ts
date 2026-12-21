import type { ImportFailure, ImportIssue, ImportTrackSummary, ScoreFormat } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { barsWords, failureWords, formatWords, issueGroups, severityWords, timingNote, trackWords, trustLines } from "../../src/screens/library/report";

const formats: ScoreFormat[] = ["gp3", "gp4", "gp5", "gpx", "gp", "musicxml", "alphatex", "pdf"];

const issue = (code: ImportIssue["code"], bar: number | undefined, extra: Partial<ImportIssue> = {}): ImportIssue => ({
  severity: "warn",
  code,
  ...(bar === undefined ? {} : { where: { track: "t1", bar } }),
  message: `engine sentence about ${code}`,
  ...extra,
});

describe("trustLines", () => {
  it("gives notes, timing and techniques each a level and a word", () => {
    const lines = trustLines({ sequence: 1, timing: 0.55, articulation: 0.1 });
    expect(lines.map((l) => l.key)).toEqual(["notes", "timing", "techniques"]);
    expect(lines.map((l) => l.label)).toEqual(["Notes", "Timing", "Techniques"]);
    expect(lines.map((l) => l.level)).toEqual([3, 1, 0]);
    expect(new Set(lines.map((l) => l.word)).size).toBe(3);
  });

  it("puts the edges of the levels where the importer puts its own", () => {
    const level = (v: number): number => trustLines({ sequence: v, timing: 1, articulation: 1 })[0]?.level ?? -1;
    expect([1, 0.9, 0.89, 0.6, 0.59, 0.3, 0.29, 0].map(level)).toEqual([3, 3, 2, 2, 1, 1, 0, 0]);
  });
});

describe("timingNote", () => {
  it("says so when the timing is too loose to play along at tempo", () => {
    expect(timingNote({ sequence: 1, timing: 0.4, articulation: 1 })).toMatch(/step/i);
    expect(timingNote({ sequence: 1, timing: 0.5, articulation: 1 })).toBeNull();
    expect(timingNote({ sequence: 1, timing: 1, articulation: 1 })).toBeNull();
  });
});

describe("barsWords", () => {
  it("lists a few bars and counts the rest", () => {
    expect(barsWords([])).toBe("");
    expect(barsWords([5])).toBe("bar 5");
    expect(barsWords([3, 7])).toBe("bars 3 and 7");
    expect(barsWords([3, 7, 9])).toBe("bars 3, 7 and 9");
    expect(barsWords([3, 7, 9, 12])).toBe("bars 3, 7, 9 and 12");
    expect(barsWords([3, 7, 9, 12, 14, 20, 21])).toBe("bars 3, 7, 9, 12 and 3 more");
    expect(barsWords([1, 2, 3, 4, 5, 6], 2)).toBe("bars 1, 2 and 4 more");
  });
});

describe("issueGroups", () => {
  it("counts bars from one, because the importer counts from zero", () => {
    const [g] = issueGroups([issue("bend-on-open-string", 0), issue("bend-on-open-string", 6)], "t1");
    expect(g?.bars).toEqual([1, 7]);
    expect(g?.count).toBe(2);
  });

  it("lists each issue once, even when the file says it twice", () => {
    const groups = issueGroups([issue("overlapping-notes", 4), issue("overlapping-notes", 4), issue("overlapping-notes", 9)], null);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ count: 2, bars: [5, 10] });
  });

  it("groups many of a kind into one entry, with the bars in order", () => {
    const many = Array.from({ length: 300 }, (_, i) => issue("bend-on-open-string", 299 - i));
    const groups = issueGroups(many, "t1");
    expect(groups).toHaveLength(1);
    expect(groups[0]?.count).toBe(300);
    expect(groups[0]?.bars.slice(0, 3)).toEqual([1, 2, 3]);
  });

  it("puts problems before warnings before notes", () => {
    const groups = issueGroups([issue("whammy-ignored", 1, { severity: "info" }), issue("bar-overfilled", 2, { severity: "error" }), issue("empty-track", 3)], null);
    expect(groups.map((g) => g.severity)).toEqual(["error", "warn", "info"]);
  });

  it("shows the issues of the chosen track and of the whole file, not of the other tracks", () => {
    const mine = issue("overlapping-notes", 2);
    const other = issue("overlapping-notes", 3, { where: { track: "t2", bar: 3 } });
    const file = issue("whammy-ignored", undefined, { severity: "info" });
    const groups = issueGroups([mine, other, file], "t1");
    expect(groups.flatMap((g) => g.bars)).toEqual([3]);
    expect(groups).toHaveLength(2);
    // No track chosen yet: all of them.
    expect(issueGroups([mine, other, file], null).flatMap((g) => g.bars)).toEqual([3, 4]);
  });

  it("uses words, not codes, and keeps the importer's sentence only for a kind it has no words for", () => {
    const [known] = issueGroups([issue("pitch-mismatch", 1)], null);
    expect(known?.title).toMatch(/^[A-Z].*[a-z]$/);
    expect(known?.title).not.toContain("-");
    expect(known?.detail).toBeNull();
    const [unknown] = issueGroups([issue("invented-code" as ImportIssue["code"], 1)], null);
    expect(unknown?.detail).toBe("engine sentence about invented-code");
  });

  it("makes the importer's sentence safe to show", () => {
    const [g] = issueGroups([issue("invented-code" as ImportIssue["code"], 1, { message: `bad\u202E${"z".repeat(1000)}` })], null);
    expect(g?.detail).not.toContain("\u202E");
    expect([...(g?.detail ?? "")].length).toBeLessThanOrEqual(160);
  });
});

describe("severityWords", () => {
  it("names the three kinds", () => {
    expect([severityWords("error"), severityWords("warn"), severityWords("info")]).toEqual(["Problem", "Warning", "Note"]);
  });
});

describe("trackWords", () => {
  const track: ImportTrackSummary = {
    id: "t1",
    name: "Lead guitar",
    strings: 6,
    // From string 1, the highest: E4 B3 G3 D3 A2 E2.
    tuning: [64, 59, 55, 50, 45, 40],
    capo: 0,
    isPercussion: false,
    noteCount: 112,
    confidence: { sequence: 1, timing: 1, articulation: 1 },
  };

  it("names strings, tuning from the lowest string, and notes", () => {
    expect(trackWords(track)).toEqual({ name: "Lead guitar", detail: "6 strings, E A D G B E, 112 notes" });
  });

  it("says the capo, a drop tuning with its sharps, and singular nouns", () => {
    expect(trackWords({ ...track, capo: 2, tuning: [64, 59, 55, 50, 45, 38], noteCount: 1 }).detail).toBe("6 strings, D A D G B E, capo 2, 1 note");
    expect(trackWords({ ...track, strings: 1, tuning: [66], noteCount: 0 }).detail).toBe("1 string, F#, 0 notes");
  });

  it("makes a hostile name safe to show", () => {
    expect(trackWords({ ...track, name: `Lead\u202E${"q".repeat(500)}` }).name).not.toContain("\u202E");
    expect([...trackWords({ ...track, name: "q".repeat(500) }).name].length).toBeLessThanOrEqual(60);
  });
});

describe("formatWords", () => {
  it("names every format the importer knows", () => {
    expect(formats.map(formatWords)).toEqual(["Guitar Pro 3", "Guitar Pro 4", "Guitar Pro 5", "Guitar Pro 6", "Guitar Pro 7 or 8", "MusicXML", "alphaTex", "PDF"]);
  });
});

describe("failureWords", () => {
  const failures: (ImportFailure | null)[] = ["unrecognised-format", "unsupported-format", "corrupt-file", "file-too-large", "import-timeout", "no-tracks", "too-complex", null];

  it.each(failures)("says what is wrong and what to do for %s", (failure) => {
    const { what, next } = failureWords(failure);
    expect(what).toMatch(/^[A-Z].*\.$/);
    expect(next).toMatch(/^[A-Z].*\.$/);
    expect(`${what}${next}`).not.toContain("\u2014");
  });

  it("tells a file without a guitar track from one that cannot be read", () => {
    expect(failureWords("no-tracks").what).toMatch(/guitar track/i);
    expect(failureWords("unrecognised-format").what).not.toMatch(/guitar track/i);
  });
});
