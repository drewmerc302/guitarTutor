import type {
  DegreeLabel,
  ParentScaleId,
  PentatonicWithin,
  PitchClass,
  Result,
  ScaleDef,
  ScaleDegreeNumber,
  ScaleId,
  ScaleParent,
} from "@gt/contracts";
import { SCALES } from "./catalogue.js";

export { SCALES } from "./catalogue.js";

/**
 * Failure code of `getScale`: the id is not one of the 41 catalogue entries.
 * @public
 */
export type ScaleLookupFailure = "unknown-scale";

const MAJOR_SEMITONES = [0, 2, 4, 5, 7, 9, 11] as const;

/** Degree labels of scales that are not seven-note, written out (tone order matches `intervals`). */
const EXPLICIT_LABELS: Partial<Record<ScaleId, DegreeLabel[]>> = {
  altered: ["1", "b2", "#2", "3", "#4", "b6", "b7"],
  "major-pentatonic": ["1", "2", "3", "5", "6"],
  "minor-pentatonic": ["1", "b3", "4", "5", "b7"],
  "major-blues": ["1", "2", "b3", "3", "5", "6"],
  "minor-blues": ["1", "b3", "4", "b5", "5", "b7"],
  "whole-tone": ["1", "2", "3", "#4", "#5", "#6"],
  "diminished-half-whole": ["1", "b2", "b3", "3", "#4", "5", "6", "b7"],
  "diminished-whole-half": ["1", "2", "b3", "4", "b5", "b6", "6", "7"],
  augmented: ["1", "#2", "3", "5", "#5", "7"],
  hirajoshi: ["1", "2", "b3", "5", "b6"],
  "in-sen": ["1", "b2", "4", "5", "b7"],
  "bebop-dominant": ["1", "2", "3", "4", "5", "6", "b7", "7"],
};

function label(offset: number, degree: number): DegreeLabel {
  const prefix = offset < 0 ? "b".repeat(-offset) : "#".repeat(offset);
  return `${prefix}${degree}` as DegreeLabel;
}

/**
 * Looks up a catalogue entry by an untyped id.
 * @public
 */
export function getScale(id: string): Result<ScaleDef, ScaleLookupFailure> {
  if (Object.prototype.hasOwnProperty.call(SCALES, id)) {
    return { ok: true, value: SCALES[id as ScaleId] };
  }
  return { ok: false, reason: "unknown-scale", message: `unknown scale id "${id}"` };
}

/**
 * The seven modes of a parent scale in degree order (the parent itself first).
 * @public
 */
export function modesOf(parentId: ParentScaleId): ScaleDef[] {
  const modes: ScaleDef[] = [];
  for (const def of Object.values<ScaleDef>(SCALES)) {
    if (def.parent?.scale === parentId) modes.push(def);
  }
  return modes.sort((a, b) => (a.parent?.degree ?? 0) - (b.parent?.degree ?? 0));
}

/**
 * Where a scale sits inside its parent, or `undefined` when it is not a mode.
 * The parents themselves are degree 1 of themselves.
 * @public
 */
export function parentOf(scaleId: ScaleId): ScaleParent | undefined {
  const parent = SCALES[scaleId].parent;
  return parent === undefined ? undefined : { ...parent };
}

/**
 * Pitch classes of a scale on `tonic`, in scale order starting with the tonic.
 * @public
 */
export function scalePcs(tonic: PitchClass, id: ScaleId): PitchClass[] {
  return SCALES[id].intervals.map((s) => ((tonic + s) % 12) as PitchClass);
}

/**
 * Semitones above the tonic of the tones that give the scale its colour
 * (Lydian: `[6]`). Empty when the entry defines none.
 * @public
 */
export function characteristicTones(id: ScaleId): number[] {
  return [...(SCALES[id].characteristic ?? [])];
}

/**
 * Display label of each tone of the scale, in `intervals` order (`1`, `b3`,
 * `#4`...). Seven-note scales take one degree number per tone; the rest use
 * a written-out table.
 * @public
 */
export function degreeLabels(id: ScaleId): DegreeLabel[] {
  const explicit = EXPLICIT_LABELS[id];
  if (explicit !== undefined) return [...explicit];
  return SCALES[id].intervals.map((s, i) => label(s - (MAJOR_SEMITONES[i] as number), i + 1));
}

/**
 * The pentatonics whose notes are a subset of a seven-note scale, ordered by
 * the degree their root sits on (major before minor). Scales of any other
 * size return an empty list.
 * @public
 */
export function pentatonicsWithin(scaleId: ScaleId): PentatonicWithin[] {
  const intervals = SCALES[scaleId].intervals;
  if (intervals.length !== 7) return [];
  const have = new Set(intervals);
  const found: PentatonicWithin[] = [];
  intervals.forEach((offset, i) => {
    for (const scale of ["major-pentatonic", "minor-pentatonic"] as const) {
      if (SCALES[scale].intervals.every((s) => have.has((s + offset) % 12))) {
        found.push({ scale, degree: (i + 1) as ScaleDegreeNumber, offset });
      }
    }
  });
  return found;
}
