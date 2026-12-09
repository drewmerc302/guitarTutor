import type {
  CagedShape,
  CagedShapeFailure,
  ChordSymbol,
  FretNumber,
  Instrument,
  NoteName,
  PitchClass,
  Result,
  StringSet,
  TriadFailure,
  TriadInversion,
  TriadNote,
  TriadPathOptions,
  TriadQualityId,
  TriadVoicing,
} from "@gt/contracts";
import { CHORDS, chordToneRole, pc } from "@gt/theory";
import { TUNINGS } from "../instrument/index.js";
import { positions } from "../positions/index.js";

const TRIAD_QUALITIES: readonly string[] = ["maj", "m", "dim", "aug", "sus2", "sus4"];

/** Highest fret used when the caller gives none (contract default of `TriadPathOptions.maxFret`). */
const DEFAULT_MAX_FRET = 15;

/** Widest fret span of a grip: four frets, one per finger. */
const MAX_SPAN = 4;

const mod12 = (x: number): number => ((x % 12) + 12) % 12;

function defaultInstrument(): Instrument {
  return { tuning: [...TUNINGS.standard.tuning], capo: 0, frets: 24 };
}

function isTriadQuality(q: string): q is TriadQualityId {
  return TRIAD_QUALITIES.includes(q);
}

/**
 * Every set of three adjacent strings on an instrument with `n` strings,
 * lowest-pitched set first, each set lowest-pitched string first: on six
 * strings `[6,5,4]`, `[5,4,3]`, `[4,3,2]`, `[3,2,1]`.
 */
function allStringSets(n: number): StringSet[] {
  const out: StringSet[] = [];
  for (let low = n; low >= 3; low--) out.push([low, low - 1, low - 2]);
  return out;
}

/** True when `set` is three adjacent strings, lowest-pitched first, all on the instrument. */
function validSet(inst: Instrument, set: StringSet): boolean {
  const [a, b, c] = set;
  return (
    Number.isInteger(a) && b === a - 1 && c === a - 2 && c >= 1 && a <= inst.tuning.length
  );
}

/** Tone order, low to high, of each inversion: indices into the quality's three intervals. */
const INVERSION_ORDER: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [1, 2, 0],
  [2, 0, 1],
];

function freezeVoicing(v: TriadVoicing): TriadVoicing {
  for (const n of v.notes) Object.freeze(n);
  Object.freeze(v.notes);
  Object.freeze(v.stringSet);
  Object.freeze(v.root);
  return Object.freeze(v);
}

/**
 * Every three-note grip of a triad on three adjacent strings.
 *
 * For each inversion the tones are ordered low to high across the strings of
 * `stringSet` (lowest-pitched string first). A grip keeps one fret per string,
 * 0 to `maxFret` (also capped at the instrument's last fret), such that the
 * pitches rise from string to string and the frets span at most 4 (the open
 * string counts as fret 0). Results are ordered by inversion (root position,
 * first, second), then by the bass note's fret, then by the next frets. Each
 * grip's `notes` are low to high in pitch, one per string of `stringSet`.
 *
 * Failures: `unsupported-quality` when `quality` is not a three-tone triad
 * quality; `no-candidates` when `stringSet` is not three adjacent strings of
 * the instrument, or when no grip exists within `maxFret`.
 *
 * Every returned object is frozen.
 * @public
 */
export function triadVoicings(
  inst: Instrument,
  root: NoteName,
  quality: TriadQualityId,
  stringSet: StringSet,
  maxFret: FretNumber,
): Result<TriadVoicing[], TriadFailure> {
  if (!isTriadQuality(quality)) return { ok: false, reason: "unsupported-quality" };
  if (!validSet(inst, stringSet)) return { ok: false, reason: "no-candidates" };
  const symbol: ChordSymbol = { root, quality };
  const intervals = CHORDS[quality].intervals;
  const rootPc = pc(root);
  const top = Math.min(maxFret, inst.frets);
  const opens = stringSet.map((s) => (inst.tuning[s - 1] as number) + inst.capo);
  const out: TriadVoicing[] = [];
  for (const [inv, order] of INVERSION_ORDER.entries()) {
    const tonePcs = order.map((i) => mod12(rootPc + (intervals[i] as number)));
    const options = tonePcs.map((p, voice) => {
      const frets: number[] = [];
      for (let f = 0; f <= top; f++) if (mod12((opens[voice] as number) + f) === p) frets.push(f);
      return frets;
    });
    for (const f0 of options[0] as number[]) {
      for (const f1 of options[1] as number[]) {
        if ((opens[1] as number) + f1 <= (opens[0] as number) + f0) continue;
        for (const f2 of options[2] as number[]) {
          if ((opens[2] as number) + f2 <= (opens[1] as number) + f1) continue;
          if (Math.max(f0, f1, f2) - Math.min(f0, f1, f2) > MAX_SPAN) continue;
          const frets = [f0, f1, f2];
          const notes = frets.map((fret, voice): TriadNote => {
            const p = tonePcs[voice] as number;
            return {
              string: stringSet[voice] as number,
              fret,
              midi: (opens[voice] as number) + fret,
              role: chordToneRole(symbol, p as PitchClass) ?? "extension",
            };
          });
          out.push(
            freezeVoicing({
              root: { ...root },
              quality,
              stringSet: [...stringSet],
              inversion: inv as TriadInversion,
              notes: notes as TriadVoicing["notes"],
            }),
          );
        }
      }
    }
  }
  if (out.length === 0) return { ok: false, reason: "no-candidates" };
  return { ok: true, value: out };
}

/** Options shared by the functions that must look grips up on an instrument. */
type GripOptions = Pick<TriadPathOptions, "instrument" | "maxFret">;

/**
 * Fret movement between two grips: the sum, over the three voices from low
 * to high, of the absolute fret difference. On the same string set this is
 * the sum of the fret differences on each string; across different sets it
 * compares voice by voice (bass with bass, middle with middle, top with top).
 */
function movement(a: TriadVoicing, b: TriadVoicing): number {
  let total = 0;
  for (let i = 0; i < 3; i++) total += Math.abs((a.notes[i] as TriadNote).fret - (b.notes[i] as TriadNote).fret);
  return total;
}

const sameSet = (a: StringSet, b: StringSet): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/**
 * The grip of a triad nearest to `prev`: among every grip of `root` and
 * `quality` (all three inversions) on the given string sets, the one that
 * minimises the total fret movement from `prev` (sum over the three voices,
 * low to high, of the absolute fret difference). Ties go to a grip on the
 * same string set as `prev`, then to the earlier string set in `stringSets`,
 * then to the lower inversion, then to the lower bass fret.
 *
 * Grips are searched on `opts.instrument` (default: standard six-string, no
 * capo, 24 frets) up to `opts.maxFret` (default 15). String sets that are not
 * valid on the instrument are ignored.
 *
 * Failures: `unsupported-quality` for a quality that is not a triad quality;
 * `no-candidates` when `stringSets` yields no grip.
 * @public
 */
export function nearestTriad(
  prev: TriadVoicing,
  root: NoteName,
  quality: TriadQualityId,
  stringSets: readonly StringSet[],
  opts: GripOptions = {},
): Result<TriadVoicing, TriadFailure> {
  if (!isTriadQuality(quality)) return { ok: false, reason: "unsupported-quality" };
  const inst = opts.instrument ?? defaultInstrument();
  const maxFret = opts.maxFret ?? DEFAULT_MAX_FRET;
  let best: TriadVoicing | undefined;
  let bestKey: [number, number] = [Infinity, Infinity];
  for (const set of stringSets) {
    const res = triadVoicings(inst, root, quality, set, maxFret);
    if (!res.ok) continue;
    for (const v of res.value) {
      const key: [number, number] = [movement(prev, v), sameSet(prev.stringSet, v.stringSet) ? 0 : 1];
      if (key[0] < bestKey[0] || (key[0] === bestKey[0] && key[1] < bestKey[1])) {
        best = v;
        bestKey = key;
      }
    }
  }
  return best === undefined ? { ok: false, reason: "no-candidates" } : { ok: true, value: best };
}

/**
 * One grip per chord, moving as little as possible: each grip is
 * `nearestTriad` from the previous one. The first chord's grip is the nearest
 * to `opts.start` when it is given, otherwise the lowest grip of the first
 * chord (smallest sum of frets; ties go to the earlier string set, then the
 * lower inversion). Only the chord's root and quality are used (a slash bass
 * is ignored). `opts.stringSets` defaults to every adjacent set of the
 * instrument, `opts.maxFret` to 15, `opts.instrument` to standard six-string.
 * An empty chord list gives an empty path.
 *
 * Failures: `unsupported-quality` when any chord is not a triad quality;
 * `no-candidates` when a chord has no grip on the allowed string sets.
 * @public
 */
export function triadPath(
  chords: readonly ChordSymbol[],
  opts: TriadPathOptions = {},
): Result<TriadVoicing[], TriadFailure> {
  const inst = opts.instrument ?? defaultInstrument();
  const maxFret = opts.maxFret ?? DEFAULT_MAX_FRET;
  const sets = opts.stringSets ?? allStringSets(inst.tuning.length);
  for (const c of chords) if (!isTriadQuality(c.quality)) return { ok: false, reason: "unsupported-quality" };
  const out: TriadVoicing[] = [];
  let prev: TriadVoicing | undefined = opts.start;
  for (const c of chords) {
    const quality = c.quality as TriadQualityId;
    let next: TriadVoicing | undefined;
    if (prev === undefined) {
      let bestSum = Infinity;
      for (const set of sets) {
        const res = triadVoicings(inst, c.root, quality, set, maxFret);
        if (!res.ok) continue;
        for (const v of res.value) {
          const sum = v.notes[0].fret + v.notes[1].fret + v.notes[2].fret;
          if (sum < bestSum) {
            next = v;
            bestSum = sum;
          }
        }
      }
      if (next === undefined) return { ok: false, reason: "no-candidates" };
    } else {
      const res = nearestTriad(prev, c.root, quality, sets, { instrument: inst, maxFret });
      if (!res.ok) return res;
      next = res.value;
    }
    out.push(next);
    prev = next;
  }
  return { ok: true, value: out };
}

/**
 * The CAGED form whose window contains a grip. Windows are the fret ranges
 * of the five CAGED positions of the triad's root (`positions(..., "caged")`,
 * parent scale major for major, augmented and suspended triads, minor for
 * minor and diminished), each also repeated an octave up. A form matches when
 * the grip's lowest and highest frets both lie inside its window; when
 * several match, the window whose centre is nearest the grip's centre wins,
 * then the lower window.
 *
 * Grips carry no instrument, so the lookup runs on `inst` (default standard
 * six-string, no capo, 24 frets).
 *
 * When no single window contains both the grip's lowest and highest frets
 * (a grip straddling two windows), the form whose window centre is nearest
 * the grip's centre is returned instead (ties go to the lower window).
 *
 * Failure: `no-candidates` only when `positions` yields no windows.
 * @public
 */
export function cagedShapeForTriad(
  voicing: TriadVoicing,
  inst: Instrument = defaultInstrument(),
): Result<CagedShape, CagedShapeFailure> {
  const scale = voicing.quality === "m" || voicing.quality === "dim" ? "aeolian" : "ionian";
  const res = positions(inst, voicing.root, scale, "caged");
  if (!res.ok) return { ok: false, reason: "no-candidates" };
  const frets = voicing.notes.map((n) => n.fret);
  const lo = Math.min(...frets);
  const hi = Math.max(...frets);
  const mid = (lo + hi) / 2;
  let best: CagedShape | undefined;
  let bestDist = Infinity;
  let near: CagedShape | undefined;
  let nearDist = Infinity;
  for (const p of res.value) {
    for (const shift of [0, 12]) {
      const wLo = p.loFret + shift;
      const wHi = p.hiFret + shift;
      const dist = Math.abs((wLo + wHi) / 2 - mid);
      const letter = p.id as CagedShape;
      if (dist < nearDist) {
        near = letter;
        nearDist = dist;
      }
      if (lo < wLo || hi > wHi) continue;
      if (dist < bestDist) {
        best = letter;
        bestDist = dist;
      }
    }
  }
  const pick = best ?? near;
  return pick === undefined ? { ok: false, reason: "no-candidates" } : { ok: true, value: pick };
}
