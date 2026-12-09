import type {
  ChordSymbol,
  FretNumber,
  Instrument,
  Result,
  TuningId,
  Voicing,
  VoicingDescription,
  VoicingFailure,
  VoicingOptions,
} from "@gt/contracts";
import { pc } from "@gt/theory";
import { TUNINGS } from "../instrument/index.js";
import { type ChordInfo, chordInfo, isKnownQuality, mod12 } from "./chord.js";
import { type Scored, describeFrets, evaluate, toVoicing } from "./evaluate.js";
import { fingerFrets } from "./fingers.js";
import { find, regionOf } from "./finder.js";
import { AUTHORED, CAGED } from "./shapes.js";

const STANDARD = TUNINGS.standard.tuning;
/** Semitones from each string to the next lower one, strings 1 to 6, in standard tuning. */
const STANDARD_STEPS = [5, 4, 5, 5, 5] as const;

function standardInstrument(strings: number): Instrument {
  const id: TuningId =
    strings === 4
      ? "bass-four-standard"
      : strings === 5
        ? "bass-five-standard"
        : strings === 7
          ? "seven-string-standard"
          : strings === 8
            ? "eight-string-standard"
            : "standard";
  return { tuning: [...TUNINGS[id].tuning], capo: 0, frets: 24 };
}

/** Open strings 1 to 6 sound E B G D A E (pitch classes), capo included. */
function hasStandardOpenPcs(inst: Instrument): boolean {
  if (inst.tuning.length < 6) return false;
  for (let i = 0; i < 6; i++) {
    if (mod12((inst.tuning[i] as number) + inst.capo) !== mod12(STANDARD[i] as number)) return false;
  }
  return true;
}

/** Strings 1 to 6 are tuned in standard intervals (any pitch: half-step down, capo, 7 strings). */
function hasStandardSteps(inst: Instrument): boolean {
  if (inst.tuning.length < 6) return false;
  return STANDARD_STEPS.every((step, i) => (inst.tuning[i] as number) - (inst.tuning[i + 1] as number) === step);
}

function pad(frets: readonly (FretNumber | null)[], n: number): (FretNumber | null)[] {
  return Array.from({ length: n }, (_, i) => frets[i] ?? null);
}

function authoredFor(inst: Instrument, info: ChordInfo): Voicing[] {
  if (!hasStandardOpenPcs(inst) || info.bassPc !== info.rootPc) return [];
  const n = inst.tuning.length;
  const out: Voicing[] = [];
  for (const a of AUTHORED) {
    if (a.root !== info.rootPc || a.quality !== info.symbol.quality) continue;
    const s = evaluate(inst, info, pad(a.frets, n), pad(a.fingers, n) as Voicing["fingers"]);
    if (s !== null) out.push(toVoicing(inst, info, s, "authored"));
  }
  return out;
}

function cagedFor(inst: Instrument, info: ChordInfo): Voicing[] {
  const forms = CAGED[info.symbol.quality];
  if (forms === undefined || !hasStandardSteps(inst) || info.bassPc !== info.rootPc) return [];
  const n = inst.tuning.length;
  // How far string 6 sits above E, so forms land on the right root in any standard-interval tuning.
  const shift = mod12((inst.tuning[5] as number) + inst.capo - (STANDARD[5] as number));
  const found: Scored[] = [];
  for (const f of forms) {
    const k = mod12(info.rootPc - f.home - shift);
    const s = evaluate(
      inst,
      info,
      pad(
        f.frets.map((x) => (x === null ? null : x + k)),
        n,
      ),
    );
    if (s !== null) found.push(s);
  }
  found.sort((a, b) => a.position - b.position);
  return found.map((s) => toVoicing(inst, info, s, "caged"));
}

/** A finite, non-negative number, else the default. */
function sane(n: number | undefined, fallback: number): number {
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : fallback;
}

/**
 * The authored open shapes for a chord, in standard tuning without a capo
 * (empty when we wrote none, and for slash chords). Each carries its authored
 * fingering. Shapes are the standard open chords and common extensions:
 * C A G E D major, Am Em Dm, the open sevenths, major and minor sevenths,
 * sus2, sus4 and 7sus4, sixths, add9, E9, Caug, and E5 A5 D5.
 * @public
 */
export function authoredOpenShapes(symbol: ChordSymbol): Voicing[] {
  if (!isKnownQuality(symbol.quality)) return [];
  return authoredFor(standardInstrument(6), chordInfo(symbol));
}

/**
 * The CAGED movable forms of a chord on an instrument, ordered up the neck:
 * the five open shapes C, A, G, E and D moved so their root lands on the
 * chord root. Defined for major, minor, 7, maj7 and m7 on instruments whose
 * strings 1 to 6 are in standard intervals (any pitch, any capo; strings 7
 * and 8 stay muted). A form that would leave the neck or break a hand rule
 * is left out. Empty for other qualities, tunings and slash chords.
 * @public
 */
export function cagedForms(inst: Instrument, symbol: ChordSymbol): Voicing[] {
  if (!isKnownQuality(symbol.quality)) return [];
  return cagedFor(inst, chordInfo(symbol));
}

/**
 * Assign fingers and barres to a voicing's frets (1 index to 4 pinky, 0
 * open, `null` muted; no thumb). The index finger takes the lowest fretted
 * fret and barres it when two or more strings there sit in one run of
 * adjacent fretted strings (never over an open string); every other fretted
 * note gets its own finger, close to one finger per fret, fingers never
 * crossing. Returns a new voicing; fails with `no-candidates` when the shape
 * needs more than four fingers.
 * @public
 */
export function assignFingers(voicing: Voicing): Result<Voicing, VoicingFailure> {
  const f = fingerFrets(voicing.frets);
  if (f === null) return { ok: false, reason: "no-candidates", message: "needs more than four fingers" };
  return {
    ok: true,
    value: {
      ...voicing,
      frets: [...voicing.frets],
      fingers: f.fingers,
      barres: f.barres,
      toneRoles: [...voicing.toneRoles],
      omitted: [...voicing.omitted],
    },
  };
}

/**
 * Role of each sounded string (root, third, fifth, seventh, extension, or
 * doubling for a pitch class already sounded lower) and the chord tones left
 * out. For a quality that is not an own key of the quality table (including
 * `__proto__`) nothing throws: the root pitch class is tagged `root`, every
 * other sounded pitch class `extension` (later repeats `doubling`), and
 * `omitted` is empty. `inst` defaults to the standard tuning for the voicing's string count
 * (six-string standard for six, the 7 and 8-string and bass presets for
 * theirs). A sounded note outside the chord (a slash bass that is not a chord
 * tone) is tagged `extension`.
 * @public
 */
export function describeVoicing(voicing: Voicing, symbol: ChordSymbol, inst?: Instrument): VoicingDescription {
  const instrument = inst ?? standardInstrument(voicing.frets.length);
  if (!isKnownQuality(symbol.quality)) return describeUnknownQuality(instrument, symbol, voicing.frets);
  return describeFrets(instrument, chordInfo(symbol), voicing.frets);
}

/** Fallback for a quality outside the table: no chord tones are known, so only the root is named. */
function describeUnknownQuality(
  inst: Instrument,
  symbol: ChordSymbol,
  frets: readonly (FretNumber | null)[],
): VoicingDescription {
  const rootPc = mod12(pc(symbol.root));
  const roles: VoicingDescription["roles"] = frets.map(() => null);
  const notes: { index: number; midi: number }[] = [];
  frets.forEach((f, index) => {
    const open = inst.tuning[index];
    if (f !== null && open !== undefined) notes.push({ index, midi: open + inst.capo + f });
  });
  notes.sort((a, b) => a.midi - b.midi || b.index - a.index);
  const seen = new Set<number>();
  for (const note of notes) {
    const p = mod12(note.midi);
    roles[note.index] = seen.has(p) ? "doubling" : p === rootPc ? "root" : "extension";
    seen.add(p);
  }
  return { roles, omitted: [] };
}

/**
 * Playable voicings of a chord on an instrument, at most `maxResults`
 * (default 6): authored open shapes first, then CAGED forms, then the
 * finder's results, de-duplicated. The finder's results are spread over the
 * neck: the best voicing of frets 0 to 4, of 5 to 9 and of 10 and up, then
 * each region's second best, and so on.
 *
 * The finder (not authored or CAGED shapes) requires a minimum number of
 * sounded strings (lead decision J21): on instruments with 6 or more strings
 * at least `max(required tones, min(4, strings - 2))`, on smaller ones at
 * least the required tones; quality `5` is exempt down to 2 strings. Among
 * the finder's results, voicings that combine a fretted note above fret 15
 * with an open string rank after all other generated voicings.
 *
 * Options are sanitised: a `maxResults` or `maxCandidates` that is NaN,
 * infinite or negative falls back to its default (6 and 1,000), so the
 * search is always bounded; fractions are floored.
 *
 * Fails with `no-candidates` (message "unknown chord quality") when the
 * symbol's quality is not in the quality table (including `__proto__` and
 * `constructor`); the contract has no closer code. Fails with `too-many-tones` when the chord has more required tones than
 * the instrument has strings after every droppable tone is dropped, and with
 * `no-candidates` when nothing playable was
 * found.
 *
 * Required and droppable tones: every tone of the quality is required except
 * the droppable ones, which exist only for chords of four or more tones: the
 * perfect fifth first, then the ninth for 11, m11 and 13. A voicing may leave
 * out the fifth, or the fifth and the ninth, never the ninth alone. A slash
 * bass is always required. The finder stops after `maxCandidates` search leaves (default
 * 1,000) or, when `clock` is given, after `budgetMs` (default 20).
 * @public
 */
export function voicings(
  inst: Instrument,
  symbol: ChordSymbol,
  opts: VoicingOptions = {},
): Result<Voicing[], VoicingFailure> {
  if (!isKnownQuality(symbol.quality)) {
    return { ok: false, reason: "no-candidates", message: "unknown chord quality" };
  }
  const info = chordInfo(symbol);
  if (info.required.length > inst.tuning.length) {
    return { ok: false, reason: "too-many-tones", message: `${info.required.length} required tones` };
  }
  const max = Math.floor(sane(opts.maxResults, 6));
  const out: Voicing[] = [];
  const seen = new Set<string>();
  const add = (v: Voicing): void => {
    const key = v.frets.map((f) => (f === null ? "x" : String(f))).join(",");
    if (out.length < max && !seen.has(key)) {
      seen.add(key);
      out.push(v);
    }
  };
  for (const v of authoredFor(inst, info)) add(v);
  for (const v of cagedFor(inst, info)) add(v);

  if (out.length < max) {
    const found = find(inst, info, {
      maxCandidates: Math.floor(sane(opts.maxCandidates, 1000)),
      budgetMs: opts.budgetMs ?? 20,
      ...(opts.clock === undefined ? {} : { clock: opts.clock }),
    }).filter((s) => !seen.has(s.key));
    // Fretted above fret 15 plus an open string: ranked after every other generated voicing.
    const demoted = (s: Scored): boolean => s.frets.some((f) => f !== null && f > 15) && s.frets.includes(0);
    for (const group of [found.filter((s) => !demoted(s)), found.filter(demoted)]) {
      const regions: Scored[][] = [[], [], []];
      for (const s of group) (regions[regionOf(s.position)] as Scored[]).push(s);
      for (const r of regions) r.sort((a, b) => a.difficulty - b.difficulty || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
      for (let k = 0; out.length < max; k++) {
        const round = regions.map((r) => r[k]).filter((s): s is Scored => s !== undefined);
        if (round.length === 0) break;
        for (const s of round) add(toVoicing(inst, info, s, "generated"));
      }
    }
  }
  if (out.length === 0 && max > 0) return { ok: false, reason: "no-candidates" };
  return { ok: true, value: out };
}
