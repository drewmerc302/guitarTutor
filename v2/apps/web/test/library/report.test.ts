import type { ImportFailure, ImportIssue, ImportReport, ImportTrackSummary, ImportVM, ScoreFormat } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { PDF_NOTE_PREFIX } from "../../src/import/pdf";
import {
  cancelledWords,
  countsWords,
  failureWords,
  formatWords,
  importSaid,
  issueCounts,
  timingNote,
  trackWords,
} from "../../src/screens/library/report";
import { PDF_NOTE, barsWords, issueGroups, severityWords, trustLines } from "../../src/parts/importReport";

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
    expect(timingNote({ sequence: 1, timing: 0.4, articulation: 1 })).toMatch(/without sound/i);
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

  it.each(["constructor", "__proto__", "toString", "hasOwnProperty"])("takes the code %s from stored data for an unknown kind, not for one of the object's own names", (code) => {
    const [g] = issueGroups([issue(code as ImportIssue["code"], 1)], null);
    expect(g?.title).toBe("Something in the file looks odd");
    expect(g?.detail).toBe(`engine sentence about ${code}`);
  });

  it("makes the importer's sentence safe to show", () => {
    const [g] = issueGroups([issue("invented-code" as ImportIssue["code"], 1, { message: `bad\u202E${"z".repeat(1000)}` })], null);
    expect(g?.detail).not.toContain("\u202E");
    expect([...(g?.detail ?? "")].length).toBeLessThanOrEqual(160);
  });
});

describe("issueGroups: what the PDF reader says", () => {
  const pdfIssue = (text: string, bar?: number, severity: ImportIssue["severity"] = "warn"): ImportIssue => ({
    severity,
    code: "bar-underfilled",
    ...(bar === undefined ? {} : { where: { bar } }),
    message: `${PDF_NOTE_PREFIX}${text}`,
  });

  it("agrees with the importer side about what starts a note from the reader", () => {
    expect(PDF_NOTE).toBe(PDF_NOTE_PREFIX);
  });

  it("shows the reader's sentence, minus its prefix, as the title; the same sentence in many bars is one group", () => {
    const groups = issueGroups([pdfIssue("The rhythm of this bar did not add up.", 2), pdfIssue("The rhythm of this bar did not add up.", 8), pdfIssue("Only the first 60 of 90 pages were read.")], null);
    expect(groups.map((g) => g.title)).toEqual(["The rhythm of this bar did not add up.", "Only the first 60 of 90 pages were read."]);
    expect(groups[0]).toMatchObject({ count: 2, bars: [3, 9], detail: null });
  });

  it("does not fold a reader's note into the importer's own issue of the same code", () => {
    const groups = issueGroups([pdfIssue("A PDF note.", 1), issue("bar-underfilled", 1)], null);
    expect(groups).toHaveLength(2);
    expect(groups.map((g) => g.title)).toContain("A bar has fewer beats than its time signature says");
  });

  it("makes the sentence safe to show", () => {
    const [g] = issueGroups([pdfIssue(`bad\u202E${"z".repeat(1000)}`)], null);
    expect(g?.title).not.toContain("\u202E");
    expect([...(g?.title ?? "")].length).toBeLessThanOrEqual(160);
  });
});

describe("failureWords: the PDF reader's own sentence", () => {
  it("is shown in place of the code's, with a next step that fits a PDF", () => {
    const words = failureWords("unsupported-format", `${PDF_NOTE}This PDF is a scan. GuitarTutor cannot read scanned tabs.`);
    expect(words.what).toBe("This PDF is a scan. GuitarTutor cannot read scanned tabs.");
    expect(words.next).toMatch(/PDF exported from Guitar Pro/);
  });

  it("is ignored when the message is just the code's own", () => {
    expect(failureWords("unsupported-format", "This format is recognised but not supported yet.")).toEqual(failureWords("unsupported-format"));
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
    expect(formats.map(formatWords)).toEqual(["Guitar Pro 3", "Guitar Pro 4", "Guitar Pro 5", "Guitar Pro 6", "Guitar Pro 7 or 8", "MusicXML", "Text tab", "PDF"]);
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

describe("issueCounts and countsWords", () => {
  it("counts problems and warnings, each place once, notes not at all", () => {
    const issues = [
      issue("bar-overfilled", 1, { severity: "error" }),
      issue("bar-overfilled", 1, { severity: "error" }),
      issue("overlapping-notes", 2),
      issue("overlapping-notes", 3),
      issue("overlapping-notes", 4, { where: { track: "t2", bar: 4 } }),
      issue("whammy-ignored", 5, { severity: "info" }),
    ];
    expect(issueCounts(issues, "t1")).toEqual({ problems: 1, warnings: 2 });
    expect(issueCounts(issues, null)).toEqual({ problems: 1, warnings: 3 });
  });

  it("says them in words", () => {
    expect(countsWords({ problems: 0, warnings: 0 })).toBe("no problems or warnings");
    expect(countsWords({ problems: 1, warnings: 0 })).toBe("1 problem");
    expect(countsWords({ problems: 0, warnings: 3 })).toBe("3 warnings");
    expect(countsWords({ problems: 2, warnings: 1 })).toBe("2 problems and 1 warning");
  });
});

describe("what is said about the file in hand", () => {
  const trackOf = (id: string, selected = false): ImportVM["tracks"][number] => ({ id, label: id, isDefault: selected, selected });
  const report = {
    format: "gp5",
    tracks: [],
    capo: 0,
    noteCount: 3,
    confidence: { sequence: 1, timing: 1, articulation: 1 },
    defaultTrackId: "t1",
    issues: [issue("bend-on-open-string", 0, { severity: "warn" }), issue("bar-overfilled", 1, { severity: "error" })],
  } as unknown as ImportReport;
  const base: ImportVM = { status: "reading", report: null, failure: null, message: null, tracks: [] };

  it("says what is being read, with the size and the place in a run", () => {
    expect(importSaid("song.gp5", base, null, 12_400_000)).toBe("Reading song.gp5, 12.4 MB.");
    expect(importSaid("song.gp5", base, "File 1 of 2", null)).toBe("File 1 of 2. Reading song.gp5.");
  });

  it("says that it was read: format, tracks, problems and warnings", () => {
    const vm: ImportVM = { ...base, status: "done", report, tracks: [trackOf("t1", true), trackOf("t2")] };
    expect(importSaid("song.gp5", vm, "File 1 of 2", null)).toBe("File 1 of 2. Read song.gp5: Guitar Pro 5, 2 tracks, 1 problem and 1 warning.");
    expect(importSaid("song.gp5", { ...vm, tracks: [trackOf("t1", true)] }, null, null)).toContain("1 track,");
  });

  it("says that it could not be read, and why", () => {
    const said = importSaid("x.txt", { ...base, status: "failed", failure: "unrecognised-format" }, null, null);
    // The heading that takes the focus says which file it was: the line says what is wrong, once.
    expect(said).toMatch(/^Could not be added\. /);
    expect(said).not.toContain("x.txt");
    expect(said).toContain(failureWords("unrecognised-format").what);
    expect(importSaid("x.txt", { ...base, status: "failed", failure: "unrecognised-format" }, "File 2 of 3", null)).toMatch(/^File 2 of 3\. Could not be added\. /);
  });

  it("says nothing when there is no file, and makes a hostile name safe", () => {
    expect(importSaid(null, base, null, null)).toBe("");
    expect(importSaid(`a‮${"w".repeat(500)}`, base, null, null)).not.toContain("‮");
  });

  it("says that it was cancelled; that it was added is the shell's toast to say", () => {
    expect(cancelledWords("song.gp5")).toBe("Canceled song.gp5. Nothing was added.");
  });
});
