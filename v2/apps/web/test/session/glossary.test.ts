import type { ChordQualityId, ScaleId } from "@gt/contracts";
import { CHORDS, SCALES, degreeLabels } from "@gt/theory";
import { describe, expect, it } from "vitest";
import { CHORD_LINES, DOT_LINES, LABEL_LINES, SCALE_LINES, WORDS } from "../../src/session/glossary";
import { chordDegrees, scaleWords } from "../../src/session/music";

const chordIds = Object.keys(CHORDS) as ChordQualityId[];
const scaleIds = Object.keys(SCALES) as ScaleId[];
const words = (line: string): number => line.split(/\s+/).filter((w) => w !== "").length;

/** Semitones above the root of each way the lines write an interval. */
const SEMITONES: Record<string, number> = {
  "1": 0, b2: 1, "2": 2, "#2": 3, b3: 3, "3": 4, b4: 4, "4": 5, "#4": 6, b5: 6, "5": 7, "#5": 8, b6: 8,
  "6": 9, "#6": 10, bb7: 9, b7: 10, "7": 11, b9: 13, "9": 14, "#9": 15, "11": 17, "#11": 18, b13: 20, "13": 21,
};

const INTERVAL = /(?<![A-Za-z0-9#])(?:bb|b|#)?\d+(?![A-Za-z0-9#])/g;
/** "no 3", "not b6", "no 2 or b6": intervals the line says are not there. */
const ABSENT = /\b(?:no|not)\s+((?:bb|b|#)?\d+(?:\s+or\s+(?:bb|b|#)?\d+)*)/gi;
/** Other ways to name an interval, which the check would not see. */
const OTHER_FORMS = /\d(?:st|nd|rd|th)\b|\b(?:flat|flattened|sharp|sharpened|raised|lowered|second|third|fourth|fifth|sixth|seventh|ninth|eleventh|thirteenth)\b/i;

/**
 * What a line says of a type's intervals that is not true of its table. `has`
 * holds semitones above the root (above the octave for a chord's extensions)
 * and `labels` the degrees as the neck writes them.
 */
function wrongIntervals(line: string, has: readonly number[], labels: readonly string[]): string[] {
  const wrong: string[] = [];
  const present = line.replace(ABSENT, (_, list: string) => {
    for (const token of list.split(/\s+or\s+/)) {
      const s = SEMITONES[token];
      if (s === undefined || has.some((i) => i % 12 === s % 12)) wrong.push(`says no ${token}`);
    }
    return " ";
  });
  for (const [token] of present.matchAll(INTERVAL)) {
    const s = SEMITONES[token];
    if (s === undefined || !has.includes(s) || !labels.includes(token)) wrong.push(`names ${token}`);
  }
  if (/\d/.test(present.replace(INTERVAL, ""))) wrong.push("has a digit that is not an interval");
  if (OTHER_FORMS.test(line)) wrong.push("names an interval in words");
  return wrong;
}

const chordWrong = (q: ChordQualityId, line: string): string[] => wrongIntervals(line, CHORDS[q].intervals, chordDegrees(q));
const scaleWrong = (id: ScaleId, line: string): string[] => wrongIntervals(line, SCALES[id].intervals, degreeLabels(id));

/** A line that describes a type as another one, changed: the words for the other, what goes and what comes. */
interface Comparison<Id> {
  id: Id;
  than: Id;
  says: string;
  drop: string[];
  add: string[];
}

const c = <Id>(id: Id, than: Id, says: string, drop: string, add: string): Comparison<Id> => ({
  id,
  than,
  says,
  drop: drop.split(" ").filter((d) => d !== ""),
  add: add.split(" ").filter((d) => d !== ""),
});

const CHORD_COMPARISONS: Comparison<ChordQualityId>[] = [
  c("m", "maj", "major chord", "3", "b3"),
  c("6", "maj", "major chord", "", "6"),
  c("m6", "m", "minor chord", "", "6"),
  c("6/9", "maj", "major chord", "", "6 9"),
  c("7", "maj", "major chord", "", "b7"),
  c("maj7", "maj", "major chord", "", "7"),
  c("m7", "m", "minor chord", "", "b7"),
  c("mMaj7", "m", "minor chord", "", "7"),
  c("9", "maj", "major chord", "", "b7 9"),
  c("maj9", "maj", "major chord", "", "7 9"),
  c("m9", "m", "minor chord", "", "b7 9"),
  c("m11", "m", "minor chord", "", "b7 9 11"),
  c("add9", "maj", "major chord", "", "9"),
  c("madd9", "m", "minor chord", "", "9"),
  c("7b9", "maj", "major chord", "", "b7 b9"),
  c("7#9", "maj", "major chord", "", "b7 #9"),
  c("7#11", "maj", "major chord", "", "b7 #11"),
];

const SCALE_COMPARISONS: Comparison<ScaleId>[] = [
  c("aeolian", "ionian", "major scale", "3 6 7", "b3 b6 b7"),
  c("dorian", "aeolian", "natural minor", "b6", "6"),
  c("phrygian", "aeolian", "natural minor", "2", "b2"),
  c("lydian", "ionian", "major scale", "4", "#4"),
  c("mixolydian", "ionian", "major scale", "7", "b7"),
  c("locrian", "aeolian", "natural minor", "2 5", "b2 b5"),
  c("melodic-minor", "ionian", "major scale", "3", "b3"),
  c("dorian-b2", "dorian", "dorian", "2", "b2"),
  c("lydian-augmented", "lydian", "lydian", "5", "#5"),
  c("lydian-dominant", "lydian", "lydian", "7", "b7"),
  c("mixolydian-b6", "mixolydian", "mixolydian", "6", "b6"),
  c("locrian-natural-2", "locrian", "locrian", "b2", "2"),
  c("harmonic-minor", "aeolian", "natural minor", "b7", "7"),
  c("locrian-natural-6", "locrian", "locrian", "b6", "6"),
  c("ionian-augmented", "ionian", "major scale", "5", "#5"),
  c("dorian-sharp-4", "dorian", "dorian", "4", "#4"),
  c("phrygian-dominant", "phrygian", "phrygian", "b3", "3"),
  c("lydian-sharp-2", "lydian", "lydian", "2", "#2"),
  c("ultralocrian", "locrian", "locrian", "4 b7", "b4 bb7"),
  c("harmonic-major", "ionian", "major scale", "6", "b6"),
  c("dorian-b5", "dorian", "dorian", "5", "b5"),
  c("phrygian-b4", "phrygian", "phrygian", "4", "b4"),
  c("lydian-b3", "lydian", "lydian", "3", "b3"),
  c("mixolydian-b2", "mixolydian", "mixolydian", "2", "b2"),
  c("lydian-augmented-sharp-2", "lydian", "lydian", "2 5", "#2 #5"),
  c("locrian-bb7", "locrian", "locrian", "b7", "bb7"),
  c("major-pentatonic", "ionian", "major scale", "4 7", ""),
  c("minor-pentatonic", "aeolian", "natural minor", "2 b6", ""),
  c("major-blues", "major-pentatonic", "major pentatonic", "", "b3"),
  c("minor-blues", "minor-pentatonic", "minor pentatonic", "", "b5"),
  c("double-harmonic", "ionian", "major scale", "2 6", "b2 b6"),
  c("hungarian-minor", "harmonic-minor", "harmonic minor", "4", "#4"),
  c("bebop-dominant", "mixolydian", "mixolydian", "", "7"),
];

/** Whether `of` is `than` with `drop` taken out and `add` put in, each of them a real change. */
function holds(of: readonly string[], than: readonly string[], drop: readonly string[], add: readonly string[]): boolean {
  if (!drop.every((d) => than.includes(d)) || add.some((d) => than.includes(d))) return false;
  const built = [...than.filter((d) => !drop.includes(d)), ...add];
  return [...built].sort().join(" ") === [...of].sort().join(" ");
}

/** The distances in semitones from each note of a scale to the next, round to the octave. */
const steps = (id: ScaleId): number[] => SCALES[id].intervals.map((s, i, all) => (all[i + 1] ?? 12) - s);

describe("a line for every chord type and scale", () => {
  it("has one for every id and no other", () => {
    expect(Object.keys(CHORD_LINES).sort()).toEqual([...chordIds].sort());
    expect(Object.keys(SCALE_LINES).sort()).toEqual([...scaleIds].sort());
    for (const line of [...Object.values(CHORD_LINES), ...Object.values(SCALE_LINES)]) expect(line.trim()).not.toBe("");
  });

  it("is at most 14 words", () => {
    const long = [...Object.values(CHORD_LINES), ...Object.values(SCALE_LINES)].filter((l) => words(l) > 14);
    expect(long).toEqual([]);
  });

  it("does not repeat the name of its type", () => {
    expect(scaleIds.filter((id) => SCALE_LINES[id].toLowerCase().includes(scaleWords(id).toLowerCase()))).toEqual([]);
    expect(CHORD_LINES.maj).not.toMatch(/major/i);
    // "partner of a major chord" is the one comparison the minor chord makes.
    expect(CHORD_LINES.m).not.toMatch(/minor/i);
  });

  it("names only intervals the type has, and leaves out only ones it has not", () => {
    expect(chordIds.flatMap((q) => chordWrong(q, CHORD_LINES[q]).map((w) => `${q}: ${w}`))).toEqual([]);
    expect(scaleIds.flatMap((id) => scaleWrong(id, SCALE_LINES[id]).map((w) => `${id}: ${w}`))).toEqual([]);
  });

  it("catches a wrong line", () => {
    expect(scaleWrong("minor-pentatonic", "Natural minor with 6.")).toEqual(["names 6"]);
    expect(scaleWrong("dorian", "No 6 here.")).toEqual(["says no 6"]);
    expect(scaleWrong("minor-blues", "Adds #4.")).toEqual(["names #4"]);
    expect(chordWrong("7", "Major chord plus 7.")).toEqual(["names 7"]);
    expect(chordWrong("add9", "Adds 2.")).toEqual(["names 2"]);
    expect(chordWrong("11", "1, 3, 5.")).toEqual(["names 3"]);
    expect(chordWrong("maj", "A flat 3rd.")).toContain("names an interval in words");
    expect(holds(degreeLabels("dorian"), degreeLabels("aeolian"), ["2"], ["b2"])).toBe(false);
  });

  it("compares types as their tables do", () => {
    for (const x of CHORD_COMPARISONS) {
      expect(CHORD_LINES[x.id].toLowerCase(), x.id).toContain(x.says);
      expect(holds(chordDegrees(x.id), chordDegrees(x.than), x.drop, x.add), x.id).toBe(true);
    }
    for (const x of SCALE_COMPARISONS) {
      expect(SCALE_LINES[x.id].toLowerCase(), x.id).toContain(x.says);
      expect(holds(degreeLabels(x.id), degreeLabels(x.than), x.drop, x.add), x.id).toBe(true);
    }
  });

  it("describes the evenly built types as they are", () => {
    expect(steps("whole-tone")).toEqual([2, 2, 2, 2, 2, 2]);
    expect(steps("diminished-half-whole")).toEqual([1, 2, 1, 2, 1, 2, 1, 2]);
    expect(steps("diminished-whole-half")).toEqual([2, 1, 2, 1, 2, 1, 2, 1]);
    expect(steps("augmented")).toEqual([3, 1, 3, 1, 3, 1]);
    expect(CHORDS.dim7.intervals).toEqual([0, 3, 6, 9]);
  });
});

describe("the lines of the help sheet", () => {
  const all = [...Object.values(DOT_LINES), ...Object.values(LABEL_LINES), ...WORDS.map((w) => w.line)];

  it("has the words of the sheet in order", () => {
    expect(WORDS.map((w) => w.word)).toEqual([
      "root", "interval", "semitone", "box", "diagonal", "blues boxes", "CAGED", "three notes per string", "voicing", "barre",
      "arpeggio", "sweep picking", "triad", "inversion", "mode", "key", "relative minor",
    ]);
  });

  it("is at most 20 words a sentence, and only voicing has a second sentence that takes it past that", () => {
    expect(all.filter((l) => words(l) > 20)).toEqual([WORDS.find((w) => w.word === "voicing")?.line]);
    expect(all.flatMap((l) => l.split(/(?<=\.) /)).filter((s) => words(s) > 20)).toEqual([]);
    expect(WORDS.find((w) => w.word === "voicing")?.line).toContain("Tap a root on the neck to see the shape built on it.");
  });

  it("has no em-dash anywhere", () => {
    expect([...all, ...Object.values(CHORD_LINES), ...Object.values(SCALE_LINES)].filter((l) => l.includes("\u2014"))).toEqual([]);
  });
});
