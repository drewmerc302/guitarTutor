import type { Beat, IssueSeverity, Note, Score, ScoreLocation, Track, ValidationCode, ValidationIssue } from "@gt/contracts";
import { MAX_FRET, barTicks, intIn } from "./common.js";

/** Tolerance for comparing tick sums (bar lengths can be fractional for exotic signatures). */
const EPS = 1e-6;

/**
 * Check a score against the canonical-score rules (02 section 4.3):
 * - `tuning[string - 1] + capo + fret` is the note's pitch (`pitch-mismatch`), and the string
 *   and fret exist (`string-out-of-range`, `fret-out-of-range`: frets 0 to 24);
 * - no two notes on one string overlap in a voice (`overlapping-notes`); grace beats take no
 *   time and are ignored;
 * - the beats of every non-empty voice fill the bar (`bar-underfilled` is a warning, since real
 *   files have short bars; `bar-overfilled` is an error); a bar with no beats at all is underfilled;
 * - a tie's origin exists, comes earlier in the same voice or an earlier bar, and has the same
 *   string and fret (`tie-mismatch`).
 *
 * Percussion tracks are checked for bar fill only: their notes' string and fret are not pitch data.
 * Locations use 0-based source bar indices, as everywhere in the score model; messages use
 * 1-based bar numbers for display.
 * @public
 */
export function validate(score: Score): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  for (const track of score.tracks) validateTrack(score, track, issues);
  return issues;
}

function push(
  issues: ValidationIssue[],
  severity: IssueSeverity,
  code: ValidationCode,
  where: ScoreLocation,
  message: string,
): void {
  issues.push({ severity, code, where, message });
}

function validateTrack(score: Score, track: Track, issues: ValidationIssue[]): void {
  track.bars.forEach((bar, b) => {
    const master = score.masterBars[b];
    if (master) checkFill(track, b, bar.voices, barTicks(master.timeSig), issues);
    if (track.isPercussion) return;
    bar.voices.forEach((voice, v) => {
      voice.forEach((bt, i) => {
        for (const n of bt.notes) checkNote(track, b, v, i, n, issues);
      });
      checkOverlaps(track, b, v, voice, issues);
    });
  });
}

function checkFill(track: Track, b: number, voices: Beat[][], length: number, issues: ValidationIssue[]): void {
  const display = b + 1;
  let any = false;
  voices.forEach((voice, v) => {
    const timed = voice.filter((bt) => bt.grace === undefined);
    if (timed.length === 0) return;
    any = true;
    const filled = timed.reduce((sum, bt) => sum + bt.duration, 0);
    const where: ScoreLocation = { track: track.id, bar: b, voice: v };
    if (filled < length - EPS) {
      push(issues, "warn", "bar-underfilled", where, `bar ${display}: beats fill ${filled} of ${length} ticks`);
    } else if (filled > length + EPS) {
      push(issues, "error", "bar-overfilled", where, `bar ${display}: beats fill ${filled} of ${length} ticks`);
    }
  });
  if (!any) {
    push(issues, "warn", "bar-underfilled", { track: track.id, bar: b }, `bar ${display}: no beats, ${length} ticks empty`);
  }
}

function checkNote(track: Track, b: number, v: number, i: number, n: Note, issues: ValidationIssue[]): void {
  const where: ScoreLocation = { track: track.id, bar: b, voice: v, beat: i, string: n.string };
  const inst = track.instrument;
  const stringOk = intIn(n.string, 1, inst.tuning.length);
  const fretOk = intIn(n.fret, 0, MAX_FRET);
  if (!stringOk) {
    push(issues, "error", "string-out-of-range", where, `string ${n.string} does not exist on a ${inst.tuning.length}-string instrument`);
  }
  if (!fretOk) push(issues, "error", "fret-out-of-range", where, `fret ${n.fret} is outside 0 to ${MAX_FRET}`);
  if (stringOk && fretOk) {
    const expected = (inst.tuning[n.string - 1] as number) + inst.capo + n.fret;
    if (n.midi !== expected) {
      push(
        issues,
        "error",
        "pitch-mismatch",
        where,
        `string ${n.string} fret ${n.fret} sounds MIDI ${expected} (capo ${inst.capo}), the note says ${n.midi}`,
      );
    }
  }
  if (n.tieFrom !== undefined) checkTie(track, b, v, i, n, where, issues);
}

function checkTie(
  track: Track,
  b: number,
  v: number,
  i: number,
  n: Note,
  where: ScoreLocation,
  issues: ValidationIssue[],
): void {
  const ref = n.tieFrom;
  if (ref === undefined) return;
  const origin = track.bars[ref.bar]?.voices[ref.voice]?.[ref.beat]?.notes.find((x) => x.string === ref.string);
  let problem: string | undefined;
  if (origin === undefined) {
    problem = `tie origin (bar ${ref.bar + 1}, voice ${ref.voice}, beat ${ref.beat}, string ${ref.string}) does not exist`;
  } else if (ref.string !== n.string) {
    problem = `tie origin is on string ${ref.string}, the note is on string ${n.string}`;
  } else if (origin.fret !== n.fret) {
    problem = `tie origin is fret ${origin.fret}, the note is fret ${n.fret}`;
  } else if (!(ref.bar < b || (ref.bar === b && ref.voice === v && ref.beat < i))) {
    problem = "tie origin is not earlier in the same voice or in an earlier bar";
  }
  if (problem !== undefined) push(issues, "error", "tie-mismatch", where, problem);
}

interface Span {
  start: number;
  end: number;
  beat: number;
}

function checkOverlaps(track: Track, b: number, v: number, voice: Beat[], issues: ValidationIssue[]): void {
  const byString = new Map<number, Span[]>();
  voice.forEach((bt, i) => {
    if (bt.grace !== undefined) return;
    for (const n of bt.notes) {
      const spans = byString.get(n.string) ?? [];
      spans.push({ start: bt.tick, end: bt.tick + bt.duration, beat: i });
      byString.set(n.string, spans);
    }
  });
  for (const [string, spans] of byString) {
    spans.sort((x, y) => x.start - y.start || x.beat - y.beat);
    let maxEnd = Number.NEGATIVE_INFINITY;
    for (const s of spans) {
      if (s.start < maxEnd - EPS) {
        push(
          issues,
          "error",
          "overlapping-notes",
          { track: track.id, bar: b, voice: v, beat: s.beat, string },
          `bar ${b + 1}: a note on string ${string} starts at tick ${s.start} while an earlier note on that string still sounds`,
        );
      }
      if (s.end > maxEnd) maxEnd = s.end;
    }
  }
}
