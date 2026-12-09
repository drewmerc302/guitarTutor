import type {
  FretNumber,
  Instrument,
  InstrumentFailure,
  MidiNote,
  NeckLookupFailure,
  NeckNote,
  NoteMapOptions,
  PitchClass,
  Result,
  StringNumber,
  TuningId,
  TuningPreset,
} from "@gt/contracts";

function preset(id: TuningId, name: string, tuning: MidiNote[]): TuningPreset {
  return Object.freeze({ id, name, tuning: Object.freeze(tuning) as MidiNote[] });
}

/**
 * Bundled tuning presets, MIDI numbers from string 1 (highest) to string N.
 * @public
 */
export const TUNINGS: Readonly<Record<TuningId, TuningPreset>> = Object.freeze({
  standard: preset("standard", "Standard (EADGBE)", [64, 59, 55, 50, 45, 40]),
  "half-step-down": preset("half-step-down", "Half step down", [63, 58, 54, 49, 44, 39]),
  "whole-step-down": preset("whole-step-down", "Whole step down", [62, 57, 53, 48, 43, 38]),
  "drop-d": preset("drop-d", "Drop D", [64, 59, 55, 50, 45, 38]),
  "drop-c": preset("drop-c", "Drop C", [62, 57, 53, 48, 43, 36]),
  dadgad: preset("dadgad", "DADGAD", [62, 57, 55, 50, 45, 38]),
  "open-g": preset("open-g", "Open G (DGDGBD)", [62, 59, 55, 50, 43, 38]),
  "open-d": preset("open-d", "Open D (DADF#AD)", [62, 57, 54, 50, 45, 38]),
  "open-e": preset("open-e", "Open E (EBEG#BE)", [64, 59, 56, 52, 47, 40]),
  "open-a": preset("open-a", "Open A (EAEAC#E)", [64, 61, 57, 52, 45, 40]),
  "open-c": preset("open-c", "Open C (CGCGCE)", [64, 60, 55, 48, 43, 36]),
  "seven-string-standard": preset("seven-string-standard", "7-string standard", [64, 59, 55, 50, 45, 40, 35]),
  "eight-string-standard": preset("eight-string-standard", "8-string standard", [64, 59, 55, 50, 45, 40, 35, 30]),
  "bass-four-standard": preset("bass-four-standard", "Bass 4-string standard", [43, 38, 33, 28]),
  "bass-five-standard": preset("bass-five-standard", "Bass 5-string standard", [43, 38, 33, 28, 23]),
});

const MAX_FRETS = 24;
const MAX_CAPO = 12;

/**
 * Build an instrument. Failures: tuning length outside 4..8, capo not an
 * integer in 0..12, frets not an integer in 1..24, or a tuning value that is
 * not an integer MIDI note 0..127.
 * @public
 */
export function makeInstrument(
  tuning: readonly MidiNote[],
  capo: number,
  frets: number,
): Result<Instrument, InstrumentFailure> {
  if (tuning.length < 4 || tuning.length > 8) return { ok: false, reason: "string-count-out-of-range" };
  if (tuning.some((m) => !Number.isInteger(m) || m < 0 || m > 127)) return { ok: false, reason: "invalid-tuning" };
  if (!Number.isInteger(capo) || capo < 0 || capo > MAX_CAPO) return { ok: false, reason: "capo-out-of-range" };
  if (!Number.isInteger(frets) || frets < 1 || frets > MAX_FRETS) return { ok: false, reason: "fret-count-out-of-range" };
  return { ok: true, value: { tuning: [...tuning], capo, frets } };
}

function checkString(inst: Instrument, string: StringNumber): NeckLookupFailure | null {
  return Number.isInteger(string) && string >= 1 && string <= inst.tuning.length ? null : "string-out-of-range";
}

function open(inst: Instrument, string: StringNumber): number {
  return (inst.tuning[string - 1] as number) + inst.capo;
}

/**
 * MIDI note at a string and fret (fret relative to the capo).
 * @public
 */
export function noteAt(
  inst: Instrument,
  string: StringNumber,
  fret: FretNumber,
): Result<MidiNote, NeckLookupFailure> {
  const bad = checkString(inst, string);
  if (bad) return { ok: false, reason: bad };
  if (!Number.isInteger(fret) || fret < 0 || fret > inst.frets) return { ok: false, reason: "fret-out-of-range" };
  return { ok: true, value: open(inst, string) + fret };
}

/**
 * Every fret 0..frets on a string that sounds the pitch class, ascending.
 * @public
 */
export function fretsFor(
  inst: Instrument,
  string: StringNumber,
  pcv: PitchClass,
): Result<FretNumber[], NeckLookupFailure> {
  const bad = checkString(inst, string);
  if (bad) return { ok: false, reason: bad };
  const base = open(inst, string);
  const out: FretNumber[] = [];
  for (let f = 0; f <= inst.frets; f++) if ((base + f) % 12 === pcv) out.push(f);
  return { ok: true, value: out };
}

/**
 * Every neck position within the fret range whose pitch class is in `pcs`,
 * ordered by string (highest number first) then fret. Fails with
 * `fret-out-of-range` when the range leaves 0..frets or is inverted.
 * @public
 */
export function noteMap(
  inst: Instrument,
  pcs: readonly PitchClass[],
  opts: NoteMapOptions = {},
): Result<NeckNote[], NeckLookupFailure> {
  const lo = opts.loFret ?? 0;
  const hi = opts.hiFret ?? inst.frets;
  if (!Number.isInteger(lo) || !Number.isInteger(hi) || lo < 0 || hi > inst.frets || lo > hi) {
    return { ok: false, reason: "fret-out-of-range" };
  }
  const want = new Set<number>(pcs);
  const out: NeckNote[] = [];
  for (let s = inst.tuning.length; s >= 1; s--) {
    const base = open(inst, s);
    for (let f = lo; f <= hi; f++) {
      const midi = base + f;
      const p = midi % 12;
      if (want.has(p)) out.push({ string: s, fret: f, midi, pc: p as PitchClass });
    }
  }
  return { ok: true, value: out };
}
