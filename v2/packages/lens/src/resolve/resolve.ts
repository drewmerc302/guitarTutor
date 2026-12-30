import type {
  CagedShape,
  ContextMarker,
  ExerciseInput,
  Instrument,
  Lens,
  LensBase,
  LensFailure,
  LensPosition,
  MarkerRole,
  OverlayMembership,
  PitchClass,
  Result,
  ScaleId,
} from "@gt/contracts";
import { positions } from "@gt/fretboard";
import { CHORDS, SCALES, chordPcs, pc, scalePcs, spell, spellingKey } from "@gt/theory";
import { chordDegree, clone, deepFreeze, keyDegree, mod12, noteText } from "./shared.js";

/** The cells of a position, and its CAGED shape when it has one. */
interface Region {
  contains(string: number, fret: number): boolean;
  /** Pitch classes of a position that has notes of its own, whatever the scale (the blues boxes). */
  own?: ReadonlySet<number>;
  shape?: CagedShape;
}

/** One lens of a resolve: what it shows, where, and what it counts as chord or scale. */
interface Side {
  lens: LensBase;
  region: Region;
  /** Pitch classes of the scale, when the lens is a scale lens. */
  scale: ReadonlySet<number> | undefined;
  /** Pitch classes of the chord, when the lens has one. */
  chord: ReadonlySet<number> | undefined;
  /** Pitch classes the lens shows (scale or chord tones, minus hidden degrees). */
  shown: ReadonlySet<number>;
}

const EVERYWHERE: Region = { contains: () => true };

/** A lens is a scale lens when it names a scale, or has no chord (then its key's own scale). */
function isScaleLens(l: LensBase): boolean {
  return l.scale !== undefined || l.chord === undefined;
}

/** Pitch class the lens's degrees count from: the chord root for chord-relative degrees, else the key tonic. */
function referencePc(l: LensBase): number {
  return l.degreesRelativeTo === "chord" && l.chord !== undefined ? pc(l.chord.root) : pc(l.key.tonic);
}

/** Pitch class that gets the `root` role in a lens: the chord root for a chord lens, else the key tonic. */
function rootPc(l: LensBase): number {
  return l.chord !== undefined && !isScaleLens(l) ? pc(l.chord.root) : pc(l.key.tonic);
}

function scaleOf(l: LensBase): ScaleId {
  return l.scale ?? l.key.mode;
}

function regionOf(inst: Instrument, owner: LensBase, pos: LensPosition | undefined): Result<Region, LensFailure> {
  if (pos === undefined) return { ok: true, value: EVERYWHERE };
  if (pos.system === "window") {
    const lo = pos.loFret ?? 0;
    const hi = pos.hiFret ?? inst.frets;
    return { ok: true, value: { contains: (_s, f) => f >= lo && f <= hi } };
  }
  const found = positions(inst, owner.key.tonic, scaleOf(owner), pos.system);
  if (!found.ok) return { ok: false, reason: "unsupported-system" };
  const p = found.value.find((x) => x.id === pos.id);
  if (p === undefined) return { ok: false, reason: "unknown-position" };
  const shift = 12 * (pos.octave ?? 0);
  const cells = new Set(
    p.notes
      .map((n) => ({ string: n.string, fret: n.fret + shift }))
      .filter((n) => n.fret >= 0 && n.fret <= inst.frets)
      .map((n) => `${n.string}:${n.fret}`),
  );
  const region: Region = { contains: (s, f) => cells.has(`${s}:${f}`) };
  if (p.shape !== undefined) region.shape = p.shape;
  if (pos.system === "blues") region.own = new Set(p.notes.map((n) => mod12((inst.tuning[n.string - 1] as number) + inst.capo + n.fret)));
  return { ok: true, value: region };
}

/** A failure when `l` names a scale, mode or chord quality the theory tables do not own, or a non-finite position number. */
function failureOf(l: LensBase): LensFailure | undefined {
  const known = (id: string, table: object): boolean => Object.hasOwn(table, id);
  if (!known(l.key.mode, SCALES)) return "unsupported-system";
  if (l.scale !== undefined && !known(l.scale, SCALES)) return "unsupported-system";
  if (l.chord !== undefined && !known(l.chord.quality, CHORDS)) return "unsupported-system";
  const pos = l.position;
  if (pos === undefined) return undefined;
  for (const n of [pos.octave, pos.loFret, pos.hiFret]) {
    if (n !== undefined && !Number.isFinite(n)) return "unknown-position";
  }
  return undefined;
}

function sideOf(l: LensBase, region: Region): Side {
  const scale = isScaleLens(l) ? (region.own ?? new Set<number>(scalePcs(pc(l.key.tonic), scaleOf(l)))) : undefined;
  const chord = l.chord === undefined ? undefined : new Set<number>(chordPcs(l.chord));
  const hidden = new Set((l.hiddenDegrees ?? []).map(mod12));
  const ref = referencePc(l);
  const shown = new Set<number>();
  for (const set of [scale, chord]) {
    for (const p of set ?? []) if (!hidden.has(mod12(p - ref))) shown.add(p);
  }
  return { lens: l, region, scale, chord, shown };
}

function baseOf(l: Lens): LensBase {
  const copy: Lens = clone(l);
  delete copy.overlay;
  return copy;
}

/**
 * Resolves a lens to the markers it draws on the neck, ordered by string
 * (string N, the lowest-pitched, first) and then fret.
 *
 * - Notes: every neck cell whose pitch class is in the lens's scale (`scale`,
 *   else the key's own mode, rooted on the key tonic) or chord, filtered to
 *   `position`: `window` a fret range, the others from `positions()`; a
 *   `blues` box shows its own notes, in the scale or not (`window` is a fret
 *   range; a missing bound is the nut or the last fret). `position.octave`
 *   shifts any pattern but a `window` by 12 frets per octave (absent
 *   or 0: unshifted); cells the shift moves outside 0 to the instrument's
 *   frets are dropped, so a shifted pattern may be partial. A chord lens without
 *   a scale shows only chord tones; with a scale it shows the scale and marks
 *   the chord's tones. Hidden degrees (semitones above the key tonic, or the
 *   chord root when `degreesRelativeTo` is `chord`) are not drawn.
 * - Roles: `outside` for a chord tone that is not in any scale of the
 *   resolve; then `root` (the key tonic, or the chord root of a chord-only
 *   lens); then `chordTone`; else `scaleTone`.
 * - Labels: `degree` relative to the key (the lens scale's own labels, so the
 *   blues note is b5) or, with `degreesRelativeTo: "chord"`, to the chord;
 *   `chordDegree` whenever the lens or its overlay has a chord; `note`
 *   spelled by the key.
 * - Overlay: markers carry `inOverlay`: `a` (the lens), `b` (its overlay) or
 *   `both`. An overlay without a position of its own is filtered to the lens's
 *   position, so the intersection is read over one region.
 * - `shape` is the CAGED shape of the position the marker is in, when it has
 *   one. `finger` is not set: positions carry no fingering.
 *
 * Failures: `unsupported-system` when the system cannot be built for the scale
 * (`box` of a seven-note scale, `3nps` of a pentatonic); `unknown-position` when
 * the id is missing or not one of the system's positions. A scale, key mode or
 * chord quality that is not an own key of the theory tables (including
 * `constructor` or `__proto__`), on the lens or its overlay, is
 * `unsupported-system` (no system can be built for it); a non-finite
 * `position.octave`, `loFret` or `hiFret` is `unknown-position`. Nothing
 * throws for these. Inputs are never mutated; the result is deeply frozen.
 * @public
 */
export function resolveLens(inst: Instrument, lens: Lens): Result<ContextMarker[], LensFailure> {
  const bad = failureOf(lens) ?? (lens.overlay === undefined ? undefined : failureOf(lens.overlay));
  if (bad !== undefined) return { ok: false, reason: bad };
  const a = regionOf(inst, lens, lens.position);
  if (!a.ok) return a;
  const sides = [sideOf(lens, a.value)];
  const overlay = lens.overlay;
  if (overlay !== undefined) {
    const b = overlay.position === undefined ? a : regionOf(inst, overlay, overlay.position);
    if (!b.ok) return b;
    sides.push(sideOf(overlay, b.value));
  }
  const [first, second] = sides as [Side, Side | undefined];

  const scales = sides.flatMap((s) => (s.scale === undefined ? [] : [s.scale]));
  const chords = sides.flatMap((s) => (s.chord === undefined ? [] : [s.chord]));
  const chordLens = sides.find((s) => s.lens.chord !== undefined)?.lens.chord;
  const degreeFrom = lens.degreesRelativeTo === "chord" && chordLens !== undefined ? chordLens : undefined;
  const scaleIds = [...new Set([scaleOf(lens), ...(overlay === undefined ? [] : [scaleOf(overlay)]), lens.key.mode])];
  const tonic = pc(lens.key.tonic);
  const root = rootPc(lens);
  const named = spellingKey(lens.key, lens.scale);

  const out: ContextMarker[] = [];
  for (let string = inst.tuning.length; string >= 1; string--) {
    const open = (inst.tuning[string - 1] as number) + inst.capo;
    for (let fret = 0; fret <= inst.frets; fret++) {
      const p = mod12(open + fret);
      const inA = first.shown.has(p) && first.region.contains(string, fret);
      const inB = second !== undefined && second.shown.has(p) && second.region.contains(string, fret);
      if (!inA && !inB) continue;
      const inChord = chords.some((c) => c.has(p));
      let role: MarkerRole = "scaleTone";
      if (inChord && scales.length > 0 && !scales.some((s) => s.has(p))) role = "outside";
      else if (p === root) role = "root";
      else if (inChord) role = "chordTone";
      const labels: ContextMarker["labels"] = {
        degree: degreeFrom === undefined ? keyDegree(p - tonic, scaleIds) : chordDegree(degreeFrom, p),
        note: noteText(spell(named, p as PitchClass)),
      };
      if (chordLens !== undefined) labels.chordDegree = chordDegree(chordLens, p);
      const marker: ContextMarker = { string, fret, role, tier: "current", labels };
      if (second !== undefined) {
        const membership: OverlayMembership = inA && inB ? "both" : inA ? "a" : "b";
        marker.inOverlay = membership;
      }
      const shape = (inA ? first.region.shape : undefined) ?? (inB ? second?.region.shape : undefined);
      if (shape !== undefined) marker.shape = shape;
      out.push(marker);
    }
  }
  return { ok: true, value: deepFreeze(out) };
}

/**
 * The intersection view: `a` with `b` as its overlay (`b`'s own overlay is
 * dropped, so there is at most one). Neither input is mutated; the result is
 * an independent frozen copy.
 * @public
 */
export function intersect(a: Lens, b: Lens): Lens {
  return deepFreeze({ ...baseOf(a), overlay: baseOf(b) });
}

/**
 * The lens an exercise is built on, as an independent frozen copy of
 * `input.lens`.
 * @public
 */
export function lensFromExerciseInput(input: ExerciseInput): Lens {
  return deepFreeze(clone(input.lens));
}
