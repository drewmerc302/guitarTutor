import type {
  Finger,
  FretNumber,
  Instrument,
  OmittedTone,
  ToneRole,
  Voicing,
  VoicingDescription,
  VoicingSource,
} from "@gt/contracts";
import { type ChordInfo, mod12, roleOfPc } from "./chord.js";
import { type Fingering, checkFingering, fingerFrets } from "./fingers.js";

/** A voicing that passed every hand and harmonic rule, with its rank data. */
export interface Scored {
  frets: (FretNumber | null)[];
  fingering: Fingering;
  /** Lowest fretted fret, 0 when nothing is fretted. */
  position: number;
  difficulty: number;
  /** Identity for de-duplication: the frets, string 1 first. */
  key: string;
}

/**
 * Frets a hand covers from its lowest fretted note: four, or five when that
 * note is above fret 12 on the neck (counted from the nut, so a capo counts),
 * where frets are narrow.
 */
export function maxSpan(inst: Instrument, lowestFret: number): number {
  return inst.capo + lowestFret > 12 ? 5 : 4;
}

export function fretKey(frets: readonly (FretNumber | null)[]): string {
  return frets.map((f) => (f === null ? "x" : String(f))).join(",");
}

function openMidi(inst: Instrument, string: number): number {
  return (inst.tuning[string - 1] as number) + inst.capo;
}

/**
 * Check a fret array against the hand and harmonic rules and score it.
 * `null` when any rule fails. Hand: every sounded string is contiguous (no
 * muted string between two sounded ones), fretted notes fit the hand window,
 * at most four fingers with a barre counting once, no open string behind a
 * barre. Harmony: only chord tones (or the slash bass) sound, every required
 * tone sounds, omitted tones are a prefix of the drop order, and the lowest
 * sounded pitch has the bass pitch class.
 *
 * Score (`difficulty`, lower is easier) encodes the rank order of 03
 * section 2.3 as one number: fingers, then span, then position (lowest
 * fretted fret), then more sounded strings, then a doubled root over a
 * doubled third, then fewer omitted tones.
 */
export function evaluate(
  inst: Instrument,
  info: ChordInfo,
  frets: readonly (FretNumber | null)[],
  givenFingers?: readonly (Finger | null)[],
): Scored | null {
  const n = inst.tuning.length;
  if (frets.length !== n) return null;
  let first = -1;
  let last = -1;
  let lo = Infinity;
  let hi = -Infinity;
  let lowestMidi = Infinity;
  let lowestPc = -1;
  const count = Array.from({ length: 12 }, () => 0);
  for (let i = 0; i < n; i++) {
    const f = frets[i] ?? null;
    if (f === null) continue;
    if (!Number.isInteger(f) || f < 0 || f > inst.frets) return null;
    if (first < 0) first = i;
    last = i;
    const m = openMidi(inst, i + 1) + f;
    const p = mod12(m);
    if (!info.allowed[p]) return null;
    count[p] = (count[p] ?? 0) + 1;
    if (m < lowestMidi) {
      lowestMidi = m;
      lowestPc = p;
    }
    if (f > 0) {
      if (f < lo) lo = f;
      if (f > hi) hi = f;
    }
  }
  if (first < 0) return null;
  for (let i = first; i <= last; i++) if (frets[i] === null) return null;
  if (lowestPc !== info.bassPc) return null;
  for (const p of info.required) if ((count[p] ?? 0) === 0) return null;
  // Omitted droppable tones must be a prefix of the drop order.
  let keptOne = false;
  let omitted = 0;
  for (const p of info.optional) {
    const sounded = (count[p] ?? 0) > 0;
    if (sounded) keptOne = true;
    else if (keptOne) return null;
    else omitted++;
  }
  const span = lo === Infinity ? 0 : hi - lo + 1;
  const position = lo === Infinity ? 0 : lo;
  if (span > maxSpan(inst, position)) return null;
  const fingering = givenFingers === undefined ? fingerFrets(frets) : checkFingering(frets, givenFingers);
  if (fingering === null) return null;

  const soundedStrings = last - first + 1;
  let roots = 0;
  let thirds = 0;
  for (const t of info.tones) {
    if (t.role === "root") roots += count[t.pc] ?? 0;
    if (t.role === "third") thirds += count[t.pc] ?? 0;
  }
  const doubling = thirds > 1 ? 2 : roots > 1 ? 0 : 1;
  const difficulty =
    fingering.count * 1_000_000 +
    span * 100_000 +
    position * 1_000 +
    (8 - soundedStrings) * 100 +
    doubling * 10 +
    omitted;
  return { frets: [...frets], fingering, position, difficulty, key: fretKey(frets) };
}

/**
 * Roles and omitted tones of a fret array. Sounded notes are taken in pitch
 * order from the lowest (ties: the higher-numbered string first); the first
 * note of each pitch class gets its chord-tone role, later ones are
 * `doubling`. A note outside the chord (a slash bass that is not a chord
 * tone) is tagged `extension`.
 */
export function describeFrets(
  inst: Instrument,
  info: ChordInfo,
  frets: readonly (FretNumber | null)[],
): VoicingDescription {
  const roles: (ToneRole | null)[] = frets.map(() => null);
  const notes: { index: number; midi: number }[] = [];
  frets.forEach((f, index) => {
    if (f !== null && index < inst.tuning.length) notes.push({ index, midi: openMidi(inst, index + 1) + f });
  });
  notes.sort((a, b) => a.midi - b.midi || b.index - a.index);
  const seen = new Set<number>();
  for (const note of notes) {
    const p = mod12(note.midi);
    roles[note.index] = seen.has(p) ? "doubling" : roleOfPc(info, p);
    seen.add(p);
  }
  const omitted: OmittedTone[] = info.tones
    .filter((t) => !seen.has(t.pc))
    .map((t) => ({ interval: t.interval, role: t.role }));
  return { roles, omitted };
}

/** Lowest fret a diagram starts at: 1 when the shape has open strings or fits frets 1 to 4. */
function baseFretOf(frets: readonly (FretNumber | null)[], position: number): number {
  let hi = 0;
  let open = false;
  for (const f of frets) {
    if (f === 0) open = true;
    if (f !== null && f > hi) hi = f;
  }
  return open || hi <= 4 ? 1 : position;
}

export function toVoicing(inst: Instrument, info: ChordInfo, s: Scored, source: VoicingSource): Voicing {
  const d = describeFrets(inst, info, s.frets);
  return {
    frets: [...s.frets],
    fingers: [...s.fingering.fingers],
    barres: s.fingering.barres.map((b) => ({ ...b })),
    baseFret: baseFretOf(s.frets, s.position),
    toneRoles: d.roles,
    omitted: d.omitted.map((o) => o.interval),
    source,
    difficulty: s.difficulty,
  };
}
