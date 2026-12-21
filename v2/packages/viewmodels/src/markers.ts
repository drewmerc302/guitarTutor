import type {
  ActiveMarker,
  ChordSymbol,
  ContextMarker,
  DegreeLabel,
  DegreesRelativeTo,
  Finger,
  FretboardFrame,
  Instrument,
  Key,
  MarkerColorKey,
  MarkerKind,
  MarkerRole,
  MarkerSettings,
  MarkerShape,
  MarkerVM,
  NeckVM,
  PitchClass,
  Point,
  StringVM,
  UpcomingMarker,
} from "@gt/contracts";
import { noteAt } from "@gt/fretboard";
import { spell } from "@gt/theory";
import { a11yLabel, spokenChord, spokenDegree, spokenFinger, spokenKey } from "./a11y.js";
import {
  BEND_ACROSS_MAX,
  BEND_ACROSS_PER_SEMITONE,
  BEND_ALONG_PER_SEMITONE,
  BEND_FLIP_AFTER_STRING,
  VIBRATO_DEPTH_SCALE,
  Z,
} from "./constants.js";
import { acrossAt, centreAt, fretCentre, layoutOf, transform, type Layout } from "./geometry.js";
import { clamp, deepFreeze, noteText, nz } from "./util.js";

/**
 * What the marker builder needs besides the frame: the key the degrees are
 * relative to (for the spoken description), the instrument (to name a bend
 * target), and, for a chord-relative lens, the chord.
 * @public
 */
export interface MarkerContext {
  key: Key;
  instrument: Instrument;
  /** Default `key`. With `chord`, a context marker's chord degree is used for labels and speech. */
  degreesRelativeTo?: DegreesRelativeTo;
  chord?: ChordSymbol;
}

/** A marker before label collisions are resolved. */
interface Draft {
  vm: Omit<MarkerVM, "label"> & { label: string | null };
  /** Higher wins a position's label. */
  priority: number;
}

const PRIORITY = { dimmed: 0, context: 1, visiting: 2, upcoming: 3, ghost: 4, active: 5 } as const;

const posKey = (p: { string: number; fret: number }): string => `${p.string}:${p.fret}`;

/** Where an active marker is drawn and how far it moved, for the marker and the string under it. */
interface Placement {
  rest: Point;
  at: Point;
  displacement: { along: number; across: number };
}

/** Direction bends push a string: strings 1 to 3 toward higher string numbers, the rest toward lower ones. */
function bendSide(string: number): 1 | -1 {
  return string <= BEND_FLIP_AFTER_STRING ? 1 : -1;
}

/** The across deflection per semitone: the setting when it lies in (0, 1.5], else the 0.5 default (CR-P2-1). */
function acrossPerSemitone(settings: MarkerSettings): number {
  const v = settings.acrossPerSemitone;
  return v !== undefined && Number.isFinite(v) && v > 0 && v <= BEND_ACROSS_MAX ? v : BEND_ACROSS_PER_SEMITONE;
}

/**
 * Displacement of an active marker. A bend moves it across the strings
 * (0.5 spacings per semitone unless `acrossPerSemitone` says otherwise, clamped at 1.5, limited by the neighbour cap) or
 * along the string (one fret space per semitone toward the bridge), by
 * `depiction`; vibrato adds a one-sided sideways wobble toward the bend side;
 * a slide moves it along the string.
 */
function placeActive(l: Layout, a: ActiveMarker, settings: MarkerSettings): Placement {
  let along = 0;
  let across = 0;
  const side = bendSide(a.string);
  const pitchOffset = Number.isFinite(a.pitchOffset) ? a.pitchOffset : 0;
  if (pitchOffset !== 0) {
    if (settings.depiction === "across") {
      const magnitude = Math.min(Math.abs(pitchOffset) * acrossPerSemitone(settings), BEND_ACROSS_MAX);
      across += side * Math.sign(pitchOffset) * magnitude;
    } else {
      along += pitchOffset * BEND_ALONG_PER_SEMITONE;
    }
  }
  if (a.vibrato !== undefined) {
    const wobble = (1 - Math.cos(2 * Math.PI * a.vibrato.phase)) / 2;
    across += side * a.vibrato.depth * VIBRATO_DEPTH_SCALE * wobble;
  }
  const cap = a.bend?.deflectionCap;
  if (cap !== undefined) across = Math.sign(across) * Math.min(Math.abs(across), cap);
  if (a.slide !== undefined) {
    const t = clamp(a.slide.t, 0, 1);
    along += a.slide.fromFret + (a.slide.toFret - a.slide.fromFret) * t - a.fret;
  }
  along = nz(along);
  across = nz(across);
  return {
    rest: transform(l, fretCentre(l, a.fret), acrossAt(l, a.string)),
    at: transform(l, centreAt(l, a.fret + along), acrossAt(l, a.string + across)),
    displacement: { along, across },
  };
}

function colorKey(
  colorBy: MarkerSettings["colorBy"],
  role: MarkerRole,
  parts: { finger?: Finger | undefined; inversion?: 0 | 1 | 2 | undefined; shape?: ContextMarker["shape"] },
): MarkerColorKey {
  if (colorBy === "finger" && parts.finger !== undefined) return `finger:${parts.finger}`;
  if (colorBy === "inversion" && parts.inversion !== undefined) return `inversion:${parts.inversion}`;
  if (colorBy === "shape" && parts.shape !== undefined) return `shape:${parts.shape}`;
  return `role:${role}`;
}

function labelFor(
  mode: MarkerSettings["labels"],
  degree: DegreeLabel,
  note: string,
  finger: Finger | undefined,
): string | null {
  switch (mode) {
    case "degree":
      return degree;
    case "note":
      return note;
    case "finger":
      return finger === undefined ? null : String(finger);
    case "none":
      return null;
  }
}

/** "fourth of B minor", or relative to the chord when the lens works in chord degrees. */
function degreePhrase(ctx: MarkerContext, degree: DegreeLabel, chordDegree: DegreeLabel | undefined): string {
  if (ctx.degreesRelativeTo === "chord" && ctx.chord !== undefined && chordDegree !== undefined) {
    return `${spokenDegree(chordDegree)} of ${spokenChord(ctx.chord)}`;
  }
  return `${spokenDegree(degree)} of ${spokenKey(ctx.key)}`;
}

function techniqueExtra(a: ActiveMarker): string | undefined {
  if (a.flags.dead) return "dead note";
  if (a.flags.ghost) return "ghost note";
  if (a.flags.harmonic !== undefined) return "harmonic";
  return undefined;
}

function shapeFor(a: ActiveMarker): MarkerShape {
  if (a.flags.dead) return "cross";
  if (a.flags.ghost) return "bracket";
  if (a.flags.harmonic?.kind === "natural") return "diamond";
  return "circle";
}

/**
 * The markers to draw for one frame: context, dimmed and visiting markers of
 * the lens, active markers with their bend origin ring and ghost target,
 * and upcoming markers, each with position, colour key, label, shape,
 * spoken description and draw order.
 *
 * Positions are in the unit box (`NeckVM` conventions): `rest` is the centre
 * of the fret space, `at` is `rest` plus the displacement. Label collisions are
 * resolved here, active over upcoming over visiting over context, and a marker
 * whose position is in `frame.suppressed` has no label. A context, visiting,
 * dimmed or upcoming marker outside the neck's fret window is left out;
 * active markers and their bend markers are always kept.
 * @public
 */
export function markerVMs(
  frame: FretboardFrame,
  neck: NeckVM,
  settings: MarkerSettings,
  ctx: MarkerContext,
): MarkerVM[] {
  const l = layoutOf(neck);
  const suppressed = new Set(frame.suppressed.map(posKey));
  const drafts: Draft[] = [];

  // Lens facts by position, so notes without their own role or shape can borrow them.
  const known = new Map<string, ContextMarker>();
  for (const m of frame.dimmed) known.set(posKey(m), m);
  for (const m of frame.context) known.set(posKey(m), m);
  for (const m of frame.visiting) known.set(posKey(m), m);

  const restOf = (string: number, fret: number): Point =>
    transform(l, fretCentre(l, fret), acrossAt(l, string));

  const addContext = (m: ContextMarker, kind: MarkerKind, priority: number, z: number, prefix: string): void => {
    const hidden = suppressed.has(posKey(m));
    const useChord = ctx.degreesRelativeTo === "chord" && m.labels.chordDegree !== undefined;
    const degree = useChord ? (m.labels.chordDegree as DegreeLabel) : m.labels.degree;
    const rest = restOf(m.string, m.fret);
    const extra = kind === "visiting" ? "outside the pattern" : undefined;
    drafts.push({
      priority,
      vm: {
        key: `${prefix}:${m.string}:${m.fret}`,
        kind,
        string: m.string,
        fret: m.fret,
        rest,
        displacement: { along: 0, across: 0 },
        at: rest,
        tier: m.tier,
        role: m.role,
        colorKey: colorKey(settings.colorBy, m.role, { finger: m.finger, inversion: m.inversion, shape: m.shape }),
        shape: "circle",
        label: hidden ? null : labelFor(settings.labels, degree, m.labels.note, m.finger),
        a11yLabel: a11yLabel({
          note: m.labels.note,
          string: m.string,
          fret: m.fret,
          degree: degreePhrase(ctx, m.labels.degree, m.labels.chordDegree),
          ...(m.finger === undefined ? {} : { finger: m.finger }),
          ...(extra === undefined ? {} : { extra }),
        }),
        z,
      },
    });
  };
  for (const m of frame.dimmed) addContext(m, "context", PRIORITY.dimmed, Z.dimmed, "dimmed");
  for (const m of frame.context) addContext(m, "context", PRIORITY.context, Z.context, "context");
  for (const m of frame.visiting) addContext(m, "visiting", PRIORITY.visiting, Z.visiting, "visiting");

  const roleAt = (string: number, fret: number): { role: MarkerRole; found: ContextMarker | undefined } => {
    const found = known.get(`${string}:${fret}`);
    return { role: found?.role ?? "outside", found };
  };

  for (const u of frame.upcoming) {
    drafts.push(upcomingDraft(u, restOf(u.string, u.fret), roleAt(u.string, u.fret), settings, ctx));
  }

  for (const a of frame.active) {
    const placement = placeActive(l, a, settings);
    const { role, found } = roleAt(a.string, a.fret);
    const finger = a.finger ?? found?.finger;
    const sounding = a.bend === undefined ? a.labels.degree : a.labels.sounding;
    // Without a finger to tell them apart, a sounding note would share its name with the pattern's marker under it.
    const extra = techniqueExtra(a) ?? (spokenFinger(a.finger) === undefined ? "sounding" : undefined);
    drafts.push({
      priority: PRIORITY.active,
      vm: {
        key: `active:${a.eventId}`,
        kind: "active",
        string: a.string,
        fret: a.fret,
        rest: placement.rest,
        displacement: placement.displacement,
        at: placement.at,
        role,
        colorKey: colorKey(settings.colorBy, role, { finger, inversion: found?.inversion, shape: found?.shape }),
        shape: shapeFor(a),
        label: labelFor(settings.labels, sounding, a.labels.note, a.finger),
        ...(a.trill === true ? { badge: "tr" as const } : {}),
        progress: a.progress,
        a11yLabel: a11yLabel({
          note: a.labels.note,
          string: a.string,
          fret: a.fret,
          degree: degreePhrase(ctx, a.labels.degree, undefined),
          ...(a.finger === undefined ? {} : { finger: a.finger }),
          ...(extra === undefined ? {} : { extra }),
        }),
        z: Z.active,
        eventId: a.eventId,
        ...(a.linkFrom !== undefined && (a.via === "hammer" || a.via === "pull" || a.via === "slide")
          ? { link: { from: restOf(a.linkFrom.string, a.linkFrom.fret), via: a.via } }
          : {}),
      },
    });
    if (a.bend !== undefined) {
      const ghost = a.bend.ghost;
      const rest = restOf(a.string, a.fret);
      drafts.push({
        priority: PRIORITY.active,
        vm: {
          key: `bend-origin:${a.eventId}`,
          kind: "bend-origin",
          string: a.string,
          fret: a.fret,
          rest,
          displacement: { along: 0, across: 0 },
          at: rest,
          role,
          colorKey: colorKey(settings.colorBy, role, { finger, inversion: found?.inversion, shape: found?.shape }),
          shape: "ring",
          label: null,
          a11yLabel: a11yLabel({
            note: a.labels.note,
            string: a.string,
            fret: a.fret,
            degree: degreePhrase(ctx, a.labels.degree, undefined),
            extra: "bend origin",
          }),
          z: Z.bendOrigin,
          eventId: a.eventId,
        },
      });
      const target = roleAt(ghost.string, ghost.fret);
      const note = ghostNote(ctx, ghost.string, ghost.fret);
      const ghostRest = restOf(ghost.string, ghost.fret);
      drafts.push({
        priority: PRIORITY.ghost,
        vm: {
          key: `bend-ghost:${a.eventId}`,
          kind: "bend-ghost",
          string: ghost.string,
          fret: ghost.fret,
          rest: ghostRest,
          displacement: { along: 0, across: 0 },
          at: ghostRest,
          role: target.role,
          colorKey: colorKey(settings.colorBy, target.role, { finger, inversion: found?.inversion, shape: found?.shape }),
          shape: "circle",
          label: labelFor(settings.labels, ghost.label, note, undefined),
          a11yLabel: a11yLabel({
            note,
            string: ghost.string,
            fret: ghost.fret,
            degree: degreePhrase(ctx, ghost.label, undefined),
            extra: "bend target",
          }),
          z: Z.bendGhost,
          eventId: a.eventId,
        },
      });
    }
  }

  // Label collisions: the highest-priority marker at a position keeps its label.
  const claim = new Map<string, number>();
  for (const d of drafts) {
    const k = posKey(d.vm);
    claim.set(k, Math.max(claim.get(k) ?? -1, d.priority));
  }
  const out: MarkerVM[] = [];
  for (const d of drafts) {
    if (d.priority < PRIORITY.ghost && (d.vm.fret < l.loFret || d.vm.fret > l.hiFret)) continue;
    const wins = d.priority >= (claim.get(posKey(d.vm)) ?? 0);
    out.push({ ...d.vm, label: wins ? d.vm.label : null });
  }
  return deepFreeze(out);
}

function upcomingDraft(
  u: UpcomingMarker,
  rest: Point,
  known: { role: MarkerRole; found: ContextMarker | undefined },
  settings: MarkerSettings,
  ctx: MarkerContext,
): Draft {
  const finger = u.finger ?? known.found?.finger;
  return {
    priority: PRIORITY.upcoming,
    vm: {
      key: `upcoming:${u.eventId}`,
      kind: "upcoming",
      string: u.string,
      fret: u.fret,
      rest,
      displacement: { along: 0, across: 0 },
      at: rest,
      role: known.role,
      colorKey: colorKey(settings.colorBy, known.role, {
        finger,
        inversion: known.found?.inversion,
        shape: known.found?.shape,
      }),
      shape: u.next ? "ring" : "dot",
      label: u.next ? labelFor(settings.labels, u.labels.degree, u.labels.note, u.finger) : null,
      a11yLabel: a11yLabel({
        note: u.labels.note,
        string: u.string,
        fret: u.fret,
        degree: degreePhrase(ctx, u.labels.degree, undefined),
        ...(u.finger === undefined ? {} : { finger: u.finger }),
        extra: u.next ? "next note" : "coming up",
      }),
      z: u.next ? Z.upcomingNext : Z.upcomingLater,
      eventId: u.eventId,
    },
  };
}

/** The note at a bend's target, spelled by the key. */
function ghostNote(ctx: MarkerContext, string: number, fret: number): string {
  const midi = noteAt(ctx.instrument, string, fret);
  if (!midi.ok) return "";
  return noteText(spell(ctx.key, (((midi.value % 12) + 12) % 12) as PitchClass));
}

/**
 * The strings as drawn, with the point a string is pulled to wherever an
 * active marker deflects it (a bend in `across` depiction, or vibrato).
 * @public
 */
export function stringVMs(frame: FretboardFrame, neck: NeckVM, settings: MarkerSettings): StringVM[] {
  const l = layoutOf(neck);
  const pulled = new Map<number, Point>();
  for (const a of frame.active) {
    const p = placeActive(l, a, settings);
    if (p.displacement.across !== 0) pulled.set(a.string, p.at);
  }
  return deepFreeze(
    neck.stringLines.map((s) => {
      const deflection = pulled.get(s.string);
      return deflection === undefined ? { string: s.string, line: s.line } : { string: s.string, line: s.line, deflection };
    }),
  );
}
