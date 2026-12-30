import type { ChordSymbol, DegreeLabel, Lens, LensBase, MarkerRole, PitchClass, ScaleId, Timeline } from "@gt/contracts";
import { chordPcs, pc, scalePcs, spell, spellingKey } from "@gt/theory";
import { chordDegree, keyDegree, mod12, noteText } from "../resolve/shared.js";

/** Labels and roles of pitches under one lens, read the way `resolveLens` reads its markers. */
export interface Labeller {
  /** Degree of a MIDI pitch: relative to the key (the lens scale's own labels) or, for `degreesRelativeTo: "chord"`, the chord. */
  degree(midi: number): DegreeLabel;
  /** Note name spelled by the key. */
  note(midi: number): string;
  /** Degree relative to the lens (or overlay) chord, when there is one. */
  chordDegree(midi: number): DegreeLabel | undefined;
  /** Role of a pitch class in the lens (see {@link labellerFor}). */
  role(midi: number): MarkerRole;
}

const byLens = new WeakMap<Lens, Labeller>();
const byTimeline = new WeakMap<Timeline, Labeller>();

const C_MAJOR = { tonic: { letter: "C", accidental: 0 }, mode: "ionian" } as const;

function isScaleLens(l: LensBase): boolean {
  return l.scale !== undefined || l.chord === undefined;
}

function scaleOf(l: LensBase): ScaleId {
  return l.scale ?? l.key.mode;
}

function build(lens: Lens): Labeller {
  const sides: LensBase[] = lens.overlay === undefined ? [lens] : [lens, lens.overlay];
  const scales = sides.filter(isScaleLens).map((s) => new Set<number>(scalePcs(pc(s.key.tonic), scaleOf(s))));
  const chords = sides.flatMap((s) => (s.chord === undefined ? [] : [new Set<number>(chordPcs(s.chord))]));
  const chordLens: ChordSymbol | undefined = sides.find((s) => s.chord !== undefined)?.chord;
  const degreeFrom = lens.degreesRelativeTo === "chord" ? chordLens : undefined;
  const scaleIds = [...new Set([...sides.map(scaleOf), lens.key.mode])];
  const tonic = pc(lens.key.tonic);
  const root = lens.chord !== undefined && !isScaleLens(lens) ? pc(lens.chord.root) : tonic;

  const named = spellingKey(lens.key, lens.scale);
  const degrees = new Map<number, DegreeLabel>();
  const notes = new Map<number, string>();
  return {
    degree(midi) {
      const p = mod12(midi);
      let d = degrees.get(p);
      if (d === undefined) {
        d = degreeFrom === undefined ? keyDegree(p - tonic, scaleIds) : chordDegree(degreeFrom, p);
        degrees.set(p, d);
      }
      return d;
    },
    note(midi) {
      const p = mod12(midi);
      let n = notes.get(p);
      if (n === undefined) {
        n = noteText(spell(named, p as PitchClass));
        notes.set(p, n);
      }
      return n;
    },
    chordDegree(midi) {
      return chordLens === undefined ? undefined : chordDegree(chordLens, mod12(midi));
    },
    role(midi) {
      const p = mod12(midi);
      const inChord = chords.some((c) => c.has(p));
      const inScale = scales.some((s) => s.has(p));
      if (inChord && scales.length > 0 && !inScale) return "outside";
      if (p === root) return "root";
      if (inChord) return "chordTone";
      return inScale ? "scaleTone" : "outside";
    },
  };
}

/**
 * The labeller of a lens, cached by lens identity (lens tracks are frozen).
 * Roles follow `resolveLens`: `outside` for a chord tone outside the scale,
 * then `root`, `chordTone`, `scaleTone`; a pitch in neither the scale nor the
 * chord (a chromatic visiting note) is also `outside`.
 */
export function labellerFor(lens: Lens): Labeller {
  let l = byLens.get(lens);
  if (l === undefined) {
    l = build(lens);
    byLens.set(lens, l);
  }
  return l;
}

/**
 * The labeller used when the lens track is empty: the timeline's key (C major
 * when it has none) with its own scale, degrees relative to the key.
 */
export function fallbackLabeller(timeline: Timeline): Labeller {
  let l = byTimeline.get(timeline);
  if (l === undefined) {
    l = build({
      key: timeline.key ?? C_MAJOR,
      degreesRelativeTo: "key",
      labels: "degree",
      colorBy: "role",
      ghosts: false,
    });
    byTimeline.set(timeline, l);
  }
  return l;
}
