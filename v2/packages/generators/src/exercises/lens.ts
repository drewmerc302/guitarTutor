import type { ArpeggioQualityId, ExerciseFailure, Fretted, Instrument, Lens, Result } from "@gt/contracts";
import { arpeggioShapes, noteMap, positions } from "@gt/fretboard";
import { chordPcs, getScale, pc, scalePcs } from "@gt/theory";

/** One fretted note of a resolved lens. */
export interface LensNote {
  string: number;
  fret: number;
  midi: number;
}

/** A lens turned into what an exercise needs. */
export interface ResolvedLens {
  /**
   * Distinct pitches, low to high; the same pitch on two strings keeps the lower-pitched string. A position made of
   * parts is these of each part, one part after another.
   */
  notes: LensNote[];
  /** Pitch class of the tonic (scale) or chord root (arpeggio). */
  rootPc: number;
  /** Pitch classes that count as chord tones for the `chord-tones` accent. */
  chordTonePcs: ReadonlySet<number>;
}

const ARPEGGIO_QUALITIES: readonly string[] = ["maj", "m", "maj7", "m7", "7", "dim", "aug", "m7b5", "dim7"];

const mod12 = (x: number): number => ((x % 12) + 12) % 12;

function toNotes(inst: Instrument, frets: readonly Fretted[]): LensNote[] {
  const sorted = frets
    .map((f) => ({
      string: f.string,
      fret: f.fret,
      midi: (inst.tuning[f.string - 1] as number) + inst.capo + f.fret,
    }))
    .sort((a, b) => a.midi - b.midi || b.string - a.string);
  const out: LensNote[] = [];
  for (const n of sorted) {
    if (out[out.length - 1]?.midi !== n.midi) out.push(n);
  }
  return out;
}

function empty(message: string): Result<ResolvedLens, ExerciseFailure> {
  return { ok: false, reason: "empty-lens", message };
}

/**
 * Resolve the minimal lens cases an exercise needs, locally (the `lens`
 * module is not a dependency of `generators`):
 *
 * - A lens with a `chord` is an arpeggio: `arpeggioShapes` of the chord root
 *   and quality. `caged` position `id` picks the shape of that form; `window`
 *   keeps the notes inside the fret range of the shape with the most of them;
 *   any other position (or none) takes the lowest shape. Qualities outside the
 *   nine arpeggio qualities have no shapes and give `empty-lens`.
 * - Otherwise it is a scale (`lens.scale`, else the key's mode) on the key's
 *   tonic. Positions of every system come from `positions` by id; a
 *   `window` is every scale note in its fret range; no position takes `box-1`
 *   (five-note scale), `3nps-1` (seven-note scale), else frets 0 to 12.
 *
 * The lens `overlay` and `hiddenDegrees` are not applied.
 */
export function resolveLensNotes(lens: Lens, inst: Instrument): Result<ResolvedLens, ExerciseFailure> {
  if (lens.chord !== undefined) return resolveArpeggio(lens, inst);
  return resolveScale(lens, inst);
}

function resolveArpeggio(lens: Lens, inst: Instrument): Result<ResolvedLens, ExerciseFailure> {
  const chord = lens.chord;
  if (chord === undefined || !ARPEGGIO_QUALITIES.includes(chord.quality)) return empty("no arpeggio shapes for this chord");
  const res = arpeggioShapes(inst, chord.root, chord.quality as ArpeggioQualityId);
  if (!res.ok || res.value.length === 0) return empty("no arpeggio shapes for this chord");
  const shapes = res.value;
  const pos = lens.position;
  let chosen: readonly Fretted[] | undefined;
  if (pos?.system === "caged") {
    chosen = shapes.find((s) => s.form === pos.id)?.notes;
  } else if (pos?.system === "window") {
    const lo = pos.loFret ?? 0;
    const hi = pos.hiFret ?? inst.frets;
    let best: Fretted[] = [];
    for (const s of shapes) {
      const inside = s.notes.filter((n) => n.fret >= lo && n.fret <= hi);
      if (inside.length > best.length) best = inside;
    }
    chosen = best;
  } else {
    chosen = shapes[0]?.notes;
  }
  if (chosen === undefined || chosen.length === 0) return empty("the position holds no arpeggio notes");
  return {
    ok: true,
    value: { notes: toNotes(inst, chosen), rootPc: pc(chord.root), chordTonePcs: new Set(chordPcs(chord)) },
  };
}

function resolveScale(lens: Lens, inst: Instrument): Result<ResolvedLens, ExerciseFailure> {
  const scaleId = lens.scale ?? lens.key.mode;
  const def = getScale(scaleId);
  if (!def.ok) return empty("unknown scale");
  const tonic = pc(lens.key.tonic);
  const intervals = def.value.intervals;
  let found: readonly Fretted[];
  let parts: readonly (readonly Fretted[])[] | undefined;
  const pos = lens.position;
  const window = (lo: number, hi: number): readonly Fretted[] => {
    const res = noteMap(inst, scalePcs(tonic, scaleId), {
      loFret: Math.max(0, lo),
      hiFret: Math.min(inst.frets, hi),
    });
    return res.ok ? res.value : [];
  };
  if (pos === undefined) {
    const system = intervals.length === 5 ? "box" : intervals.length === 7 ? "3nps" : undefined;
    const res = system === undefined ? undefined : positions(inst, tonic, scaleId, system);
    found = res?.ok ? (res.value[0]?.notes ?? []) : window(0, 12);
  } else if (pos.system === "window") {
    found = window(pos.loFret ?? 0, pos.hiFret ?? inst.frets);
  } else {
    const res = positions(inst, tonic, scaleId, pos.system);
    const at = res.ok ? res.value.find((p) => p.id === pos.id) : undefined;
    found = at?.notes ?? [];
    parts = at?.parts;
  }
  if (found.length === 0) return empty("the position holds no scale notes");
  const third = intervals.includes(4) ? 4 : intervals.includes(3) ? 3 : undefined;
  const tones = [0, ...(third === undefined ? [] : [third]), ...(intervals.includes(7) ? [7] : [])];
  return {
    ok: true,
    value: {
      notes: (parts ?? [found]).flatMap((part) => toNotes(inst, part)),
      rootPc: tonic,
      chordTonePcs: new Set(tones.map((i) => mod12(tonic + i))),
    },
  };
}
