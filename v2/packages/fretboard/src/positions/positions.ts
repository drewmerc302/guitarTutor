import type {
  CagedShape,
  Fretted,
  FretNumber,
  Instrument,
  NoteName,
  PitchClass,
  Position,
  PositionContainingFailure,
  PositionContainingOptions,
  PositionMatch,
  PositionsFailure,
  PositionSystem,
  Result,
  ScaleId,
} from "@gt/contracts";
import { SCALES, pc } from "@gt/theory";
import { TUNINGS } from "../instrument/index.js";

const mod12 = (x: number): number => ((x % 12) + 12) % 12;

/** Open-string pitch of string `s` (1 = highest), capo included. */
function open(inst: Instrument, s: number): number {
  return (inst.tuning[s - 1] as number) + inst.capo;
}

/**
 * The scale walked upwards in pitch from degree `start` (0-based) on the
 * lowest string, `perString` consecutive scale tones per string, string N to
 * string 1. The first tone sits at the lowest fret of the lowest string that
 * sounds it; when any tone would fall below the nut the whole shape moves up
 * an octave. Frets may exceed the instrument's last fret.
 */
function walk(
  inst: Instrument,
  intervals: readonly number[],
  tonic: number,
  start: number,
  perString: number,
): Fretted[] {
  const n = inst.tuning.length;
  const len = intervals.length;
  const pcAt = (i: number): number => mod12(tonic + (intervals[i % len] as number));
  let idx = start;
  const low = open(inst, n);
  let pitch = low + mod12(pcAt(idx) - low);
  const notes: Fretted[] = [];
  for (let s = n; s >= 1; s--) {
    const base = open(inst, s);
    for (let j = 0; j < perString; j++) {
      notes.push({ string: s, fret: pitch - base });
      pitch += mod12(pcAt(idx + 1) - pcAt(idx));
      idx = (idx + 1) % len;
    }
  }
  let lowest = Math.min(...notes.map((x) => x.fret));
  while (lowest < 0) {
    for (const x of notes) x.fret += 12;
    lowest += 12;
  }
  return notes;
}

function freezePosition(
  system: PositionSystem,
  id: string,
  label: string,
  notes: Fretted[],
  inst: Instrument,
  shape?: CagedShape,
): Position {
  const kept = notes
    .filter((x) => x.fret >= 0 && x.fret <= inst.frets)
    .sort((a, b) => b.string - a.string || a.fret - b.fret)
    .map((x) => Object.freeze({ string: x.string, fret: x.fret }));
  const frets = kept.map((x) => x.fret);
  return Object.freeze({
    system,
    id,
    label,
    loFret: frets.length > 0 ? Math.min(...frets) : 0,
    hiFret: frets.length > 0 ? Math.max(...frets) : 0,
    notes: Object.freeze(kept) as Fretted[],
    ...(shape === undefined ? {} : { shape }),
  });
}

/**
 * CAGED letter of pentatonic box k, index k - 1. Derived on six-string
 * standard tuning: box k's tonic locations are those of the open chord form
 * with that letter (box 1 has roots on strings 6, 4 and 1 like the open E
 * form). The same mapping holds for the major and the minor pentatonic, each
 * read against its own tonic chord.
 */
const BOX_LETTERS: readonly CagedShape[] = Object.freeze(["E", "D", "C", "A", "G"]);

/** Pitch class of each open chord form's root. */
const LETTER_PC: Readonly<Record<CagedShape, number>> = Object.freeze({ C: 0, A: 9, G: 7, E: 4, D: 2 });

const REFERENCE: Instrument = { tuning: [...TUNINGS.standard.tuning], capo: 0, frets: 24 };

/**
 * The fret window of a CAGED shape relative to `t`, the fret the open chord
 * form has moved up by (`t = 0` is the open chord). It is the span of the
 * pentatonic box with the same letter, measured once on six-string standard
 * tuning, so the windows of the five shapes chain up the neck like the boxes.
 */
function cagedWindow(letter: CagedShape, pentatonic: "major-pentatonic" | "minor-pentatonic"): [number, number] {
  const t = 5;
  const box = walk(REFERENCE, SCALES[pentatonic].intervals, mod12(LETTER_PC[letter] + t), BOX_LETTERS.indexOf(letter), 2);
  const frets = box.map((x) => x.fret);
  const lo = Math.min(...frets);
  const a = mod12(lo - t + 6) - 6;
  return [a, a + Math.max(...frets) - lo];
}

/**
 * How many semitones (0 to 11, octaves ignored) a tuning lies above standard,
 * capo not counted: the distance that more than half of its strings share,
 * otherwise 0. Strings are compared with the six of standard tuning from the
 * highest down; an instrument with fewer than six strings is a bass, whose
 * highest string is the guitar's third. So half a step down is 11, drop C is
 * 10 (five of six strings are a whole step down), drop D, seven and eight
 * strings and basses are 0, and an open tuning, whose strings are not moved
 * alike, keeps standard's 0.
 */
function tuningShift(tuning: Instrument["tuning"]): number {
  const skip = tuning.length < 6 ? 2 : 0;
  const shifts = REFERENCE.tuning.slice(skip, skip + tuning.length).map((ref, i) => mod12((tuning[i] as number) - ref));
  return shifts.find((x) => shifts.filter((y) => y === x).length * 2 > shifts.length) ?? 0;
}

/**
 * CAGED shape of pentatonic box k (1 to 5) on `inst`. The open chord forms
 * live on the six strings E A D G B E, which are strings 6 to 1 of any
 * instrument with six or more strings (a seventh or eighth string only adds
 * lower strings), so the box is read on string `min(strings, 6)`: the form
 * whose root sits at the start of the box on that string. Box k starts on
 * degree k - 1 of the lowest string and takes two degrees per string, so on
 * string 6 of a 7-string it starts on degree (k - 1 + 2) mod 5. With six
 * strings or fewer this is box k's letter, as in `BOX_LETTERS`.
 */
function boxShape(inst: Instrument, k: number): CagedShape {
  const below = inst.tuning.length - Math.min(inst.tuning.length, 6);
  return BOX_LETTERS[(k - 1 + 2 * below) % 5] as CagedShape;
}

function tonicPc(tonic: NoteName | PitchClass): number {
  return typeof tonic === "number" ? mod12(tonic) : pc(tonic);
}

/**
 * Scale positions on any instrument.
 *
 * - `box`: five two-notes-per-string shapes for a five-note scale. Box k
 *   starts on degree k on the lowest string at the lowest fret that sounds
 *   it and walks up the scale two tones per string; the whole box moves up
 *   an octave when a note would fall below the nut. Ids `box-1` to `box-5`,
 *   labels "Box 1" to "Box 5". Box 1 of a minor (or major) pentatonic starts
 *   on its own tonic, so relative major and minor share shapes under
 *   different numbers.
 * - `3nps`: seven positions for a seven-note scale, position k starting on
 *   degree k on the lowest string and taking exactly three consecutive scale
 *   tones per string (3 x string count notes). Ids `3nps-1` to `3nps-7`.
 * - `caged`: five positions, id and label by shape letter ("E shape"), in
 *   ascending fret order from the nut. The open X chord moved up `t` frets
 *   (`t = (tonic - X) mod 12`, 0 to 11) anchors shape X. The tonic is taken
 *   as it is fingered: less the capo's fret, and less the distance of a
 *   tuning that is standard moved as a whole (see `tuningShift`), so a capo
 *   at fret n gives the shapes of the key n semitones lower. The position is
 *   every scale note on every string inside that shape's fret window (see
 *   `cagedWindow`), clipped to the neck. Windows come from the major
 *   pentatonic boxes when the scale has a major third above the tonic,
 *   otherwise from the minor pentatonic boxes. On a 7-string, in drop D or
 *   in an open tuning the windows are the same frets as in standard, so the
 *   extra or retuned strings just add their notes in the window.
 *
 * Rule for `unsupported-scale`: `box` needs a five-note scale, `3nps` a
 * seven-note scale, `caged` a scale containing a major or minor third above
 * the tonic (the shape letter names that tonic chord's open form); also
 * returned for an id that is not in the catalogue.
 *
 * CAGED, box and 3nps positions are returned in their lowest octave only: the
 * shapes sit at the lowest frets where the pattern fits, and no shape is
 * repeated twelve frets up. Octave-shifted copies are expressed by
 * `LensPosition.octave` (contracts `lens.ts`) and resolved by lens's
 * `resolveLens`, not by this function.
 *
 * Notes past the instrument's last fret are dropped. Every returned object is
 * frozen.
 * @public
 */
export function positions(
  inst: Instrument,
  tonic: NoteName | PitchClass,
  scaleId: ScaleId,
  system: PositionSystem,
): Result<Position[], PositionsFailure> {
  if (!Object.prototype.hasOwnProperty.call(SCALES, scaleId)) return { ok: false, reason: "unsupported-scale" };
  const intervals = SCALES[scaleId].intervals;
  const t0 = tonicPc(tonic);
  const out: Position[] = [];
  if (system === "box" || system === "3nps") {
    const size = system === "box" ? 5 : 7;
    if (intervals.length !== size) return { ok: false, reason: "unsupported-scale" };
    for (let k = 1; k <= size; k++) {
      const notes = walk(inst, intervals, t0, k - 1, system === "box" ? 2 : 3);
      const label = system === "box" ? `Box ${k}` : `3NPS ${k}`;
      out.push(freezePosition(system, `${system}-${k}`, label, notes, inst, system === "box" ? boxShape(inst, k) : undefined));
    }
  } else if (system === "caged") {
    const pentatonic = intervals.includes(4) ? "major-pentatonic" : intervals.includes(3) ? "minor-pentatonic" : null;
    if (pentatonic === null) return { ok: false, reason: "unsupported-scale" };
    const fingered = t0 - inst.capo - tuningShift(inst.tuning);
    const pcs = new Set(intervals.map((i) => mod12(t0 + i)));
    for (const letter of BOX_LETTERS) {
      const [a, b] = cagedWindow(letter, pentatonic);
      const t = mod12(fingered - LETTER_PC[letter]);
      const lo = Math.max(0, t + a);
      const hi = Math.min(inst.frets, t + b);
      const notes: Fretted[] = [];
      for (let s = inst.tuning.length; s >= 1; s--) {
        for (let f: FretNumber = lo; f <= hi; f++) if (pcs.has(mod12(open(inst, s) + f))) notes.push({ string: s, fret: f });
      }
      out.push(freezePosition("caged", letter, `${letter} shape`, notes, inst, letter));
    }
    out.sort((x, y) => x.loFret - y.loFret || x.hiFret - y.hiFret);
  } else {
    return { ok: false, reason: "unsupported-scale" };
  }
  return { ok: true, value: Object.freeze(out) as Position[] };
}

/**
 * CAGED letter of a position: `position.shape` when set (`positions()` sets it
 * for every CAGED position and pentatonic box); otherwise the id of a CAGED
 * position, and for pentatonic box k the letter E, D, C, A, G for k = 1 to 5 (box 1 = E shape, box 3 = C
 * shape). The box mapping is defined on six-string standard tuning, where the
 * lowest string is the low E; on an instrument whose lowest string differs it
 * still names the box by number. `null` for 3NPS positions and unknown ids.
 * @public
 */
export function cagedLetterFor(position: Position): CagedShape | null {
  if (position.shape !== undefined) return position.shape;
  if (position.system === "caged") {
    return Object.prototype.hasOwnProperty.call(LETTER_PC, position.id) ? (position.id as CagedShape) : null;
  }
  if (position.system === "box") {
    const m = /^box-([1-5])$/.exec(position.id);
    return m === null ? null : (BOX_LETTERS[Number(m[1]) - 1] ?? null);
  }
  return null;
}

/**
 * The position that covers the most of `notes` (exact string and fret; each
 * entry of `notes` counts once, so a repeated note weighs more). Ties go to
 * `opts.preferId` when it is among the tied, otherwise to the earliest
 * position in the list. Fails with `no-candidates` on an empty list.
 * @public
 */
export function positionContaining(
  candidates: readonly Position[],
  notes: readonly Fretted[],
  opts: PositionContainingOptions = {},
): Result<PositionMatch, PositionContainingFailure> {
  let best = -1;
  let bestCovered = -1;
  candidates.forEach((p, i) => {
    const have = new Set(p.notes.map((x) => `${x.string}:${x.fret}`));
    const covered = notes.filter((x) => have.has(`${x.string}:${x.fret}`)).length;
    const preferred = opts.preferId !== undefined && p.id === opts.preferId;
    if (covered > bestCovered || (covered === bestCovered && preferred && candidates[best]?.id !== opts.preferId)) {
      best = i;
      bestCovered = covered;
    }
  });
  const position = candidates[best];
  if (position === undefined) return { ok: false, reason: "no-candidates" };
  return { ok: true, value: { index: best, position, covered: bestCovered } };
}
