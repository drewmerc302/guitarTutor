/**
 * The timeline compiler: one score track to a `Timeline` of fret events (03 section 5.1).
 */

import type {
  BandHit,
  BandNote,
  BarSpan,
  Beat,
  BendPoint,
  ChordSpan,
  ChordSymbol,
  CompileFailure,
  CompileOptions,
  Confidence,
  EventFlags,
  EventGroup,
  EventSlide,
  EventSource,
  EventVia,
  Finger,
  FretEvent,
  FretEventId,
  Instrument,
  Note,
  PitchCurve,
  Result,
  Score,
  SongBand,
  TempoMap,
  Tick,
  Timeline,
  Track,
  UnrolledBar,
  VibratoDepth,
} from "@gt/contracts";
import { trackInstrument, unroll } from "@gt/score";
import { applyFeel } from "./feel.js";
import { PPQ, buildTempoMap, secondsToTicks, ticksToSeconds } from "./tempo.js";

/** A grace note's length: 1/32 of a quarter (step 8). */
const GRACE_TICKS = PPQ / 32;
/** Vibrato onset cap (step 5). */
const VIBRATO_ONSET_SECONDS = 0.15;
/** Slide travel cap (step 4). */
const SLIDE_SECONDS = 0.12;
/** Share of the duration a slide or the vibrato onset may take at most. */
const QUARTER_OF = 0.25;
/** Frets travelled by a slide in or out. */
const SLIDE_IN_OUT_FRETS = 2;

/** One written note's share of an event: the origin, then each tied continuation. */
interface Piece {
  /** Absolute tick where this note starts. */
  start: Tick;
  /** Its own written length in ticks. */
  span: Tick;
  bend?: readonly BendPoint[];
}

/** Where a grace beat sits in its run of graces in front of one main beat. */
interface GraceInfo {
  kind: "before" | "on";
  /** The main beat's start (the grace's own tick when it has no main beat). */
  at: Tick;
  /** Identifies the run: one per main beat and kind. */
  run: string;
  /** Beat key of the main beat, when there is one. */
  main?: string;
  /** 0-based position in the run and the run's length. */
  j: number;
  k: number;
}

/** A beat placed in unrolled time. */
interface PlacedBeat {
  beat: Beat;
  key: string;
  bar: number;
  voice: number;
  index: number;
  sourceBar: number;
  start: Tick;
  end: Tick;
  grace?: GraceInfo;
}

/** A fret event while it is being built. */
interface Ev {
  order: number;
  tick: Tick;
  dur: Tick;
  string: number;
  fret: number;
  midi: number;
  finger?: Finger;
  tap: boolean;
  orphanTie: boolean;
  flags: EventFlags;
  pieces: Piece[];
  link?: Note["link"];
  slideIn?: Note["slideIn"];
  slideOut?: Note["slideOut"];
  vibrato?: { depth: VibratoDepth; from: Tick };
  src: EventSource;
  beatKey: string;
  grace?: GraceInfo;
  strumDir?: "down" | "up";
  dropped: boolean;
  via: EventVia;
  slide?: EventSlide;
}

/**
 * Plain-data deep copy, so nothing in the output aliases (or freezes) the input score. Own
 * `__proto__` keys (possible in parsed JSON) are skipped so the copy's prototype never changes.
 */
function copy<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => copy(v)) as T;
  if (typeof value === "object" && value !== null) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) if (v !== undefined && k !== "__proto__") out[k] = copy(v);
    return out as T;
  }
  return value;
}

/** Recursively freezes a freshly built value. */
function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** Index of the unrolled bar containing a tick (clamped to the first and last bar). */
function barIndexAt(bars: readonly UnrolledBar[], tick: Tick): number {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((bars[mid] as UnrolledBar).startTick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

/** Ticks covered by `seconds` of wall-clock time starting at `tick` (forward) or ending there (backward). */
function ticksFor(map: TempoMap, tick: Tick, seconds: number, dir: "forward" | "backward"): number {
  const at = ticksToSeconds(map, tick);
  return dir === "forward" ? secondsToTicks(map, at + seconds) - tick : tick - secondsToTicks(map, at - seconds);
}

/** Places every beat of the track in unrolled time and marks grace runs. */
function placeBeats(score: Score, track: Track, bars: readonly UnrolledBar[]): PlacedBeat[] {
  const placed: PlacedBeat[] = [];
  bars.forEach((u, ui) => {
    const bar = track.bars[u.sourceBar];
    if (bar === undefined) return;
    const feel = score.masterBars[u.sourceBar]?.tripletFeel;
    const length = u.endTick - u.startTick;
    bar.voices.forEach((voice, vi) => {
      const pending: PlacedBeat[] = [];
      const closeRun = (main: PlacedBeat | undefined): void => {
        for (const kind of ["before", "on"] as const) {
          const run = pending.filter((p) => p.beat.grace === kind);
          const runKey = `${kind}|${main?.key ?? run[0]?.key ?? ""}`;
          run.forEach((p, j) => {
            const info: GraceInfo = { kind, at: main?.start ?? p.start, run: runKey, j, k: run.length };
            if (main !== undefined) info.main = main.key;
            p.grace = info;
          });
        }
        pending.length = 0;
      };
      voice.forEach((beat, bi) => {
        const start = u.startTick + applyFeel(beat.tick, feel, length);
        const isGrace = beat.grace === "before" || beat.grace === "on";
        const end = isGrace ? start : u.startTick + applyFeel(beat.tick + beat.duration, feel, length);
        const p: PlacedBeat = {
          beat,
          key: `${ui}/${vi}/${bi}`,
          bar: ui,
          voice: vi,
          index: bi,
          sourceBar: u.sourceBar,
          start,
          end,
        };
        placed.push(p);
        if (isGrace) pending.push(p);
        else closeRun(p);
      });
      closeRun(undefined);
    });
  });
  // Time order; within one tick, voice then written order (graces precede their main beat).
  return placed.sort((a, b) => a.start - b.start || a.bar - b.bar || a.voice - b.voice || a.index - b.index);
}

function flagsOf(note: Note): EventFlags {
  const flags: EventFlags = {
    palmMute: note.palmMute,
    letRing: note.letRing,
    dead: note.dead,
    ghost: note.ghost,
    staccato: note.staccato,
    accent: note.accent,
  };
  if (note.harmonic !== undefined) flags.harmonic = { kind: note.harmonic.kind, value: note.harmonic.value };
  return flags;
}

/** Step 2: one event per note, tied notes merged into their origin. */
function emitEvents(placed: readonly PlacedBeat[]): Ev[] {
  const events: Ev[] = [];
  const latest = new Map<number, Ev>();
  const byRef = new Map<string, Ev>();
  const refKey = (bar: number, voice: number, beat: number, string: number): string => `${bar}/${voice}/${beat}/${string}`;

  for (const p of placed) {
    for (const note of p.beat.notes) {
      const isGrace = p.grace !== undefined;
      if (!isGrace && note.tieFrom !== undefined) {
        const tf = note.tieFrom;
        const last = latest.get(note.string);
        const candidates = [byRef.get(refKey(tf.bar, tf.voice, tf.beat, tf.string)), last];
        const origin = candidates.find(
          (c) => c !== undefined && c === last && c.fret === note.fret && c.tick + c.dur === p.start,
        );
        if (origin !== undefined) {
          origin.dur = p.end - origin.tick;
          const piece: Piece = { start: p.start, span: p.end - p.start };
          if (note.bend !== undefined) piece.bend = note.bend.points;
          origin.pieces.push(piece);
          if (note.link !== undefined) origin.link = note.link;
          if (note.slideOut !== undefined) origin.slideOut = note.slideOut;
          if (origin.vibrato === undefined && note.vibrato !== undefined) {
            origin.vibrato = { depth: note.vibrato, from: p.start };
          }
          byRef.set(refKey(p.sourceBar, p.voice, p.index, note.string), origin);
          continue;
        }
      }
      const piece: Piece = { start: p.start, span: p.end - p.start };
      if (note.bend !== undefined) piece.bend = note.bend.points;
      const ev: Ev = {
        order: events.length,
        tick: p.start,
        dur: p.end - p.start,
        string: note.string,
        fret: note.fret,
        midi: note.midi,
        tap: note.tap,
        orphanTie: !isGrace && note.tieFrom !== undefined,
        flags: flagsOf(note),
        pieces: [piece],
        src: { bar: p.bar, voice: p.voice, beat: p.index },
        beatKey: p.key,
        dropped: false,
        via: "pick",
      };
      if (note.finger !== undefined) ev.finger = note.finger;
      if (note.link !== undefined) ev.link = note.link;
      if (note.slideIn !== undefined) ev.slideIn = note.slideIn;
      if (note.slideOut !== undefined) ev.slideOut = note.slideOut;
      if (note.vibrato !== undefined) ev.vibrato = { depth: note.vibrato, from: p.start };
      if (p.grace !== undefined) ev.grace = p.grace;
      if (p.beat.strum !== undefined && !isGrace) ev.strumDir = p.beat.strum.dir;
      events.push(ev);
      if (!isGrace) {
        latest.set(note.string, ev);
        byRef.set(refKey(p.sourceBar, p.voice, p.index, note.string), ev);
      }
    }
  }
  return events;
}

/** Live events grouped by string, each list in time order. */
function byString(events: readonly Ev[]): Map<number, Ev[]> {
  const out = new Map<number, Ev[]>();
  for (const e of events) {
    if (e.dropped) continue;
    const list = out.get(e.string);
    if (list === undefined) out.set(e.string, [e]);
    else list.push(e);
  }
  for (const list of out.values()) list.sort((a, b) => a.tick - b.tick || a.order - b.order);
  return out;
}

/**
 * Step 7: a let-ring event sounds on to the next event on its string or the end of the bar its
 * written sound ends in, whichever comes first; it is never shortened here.
 */
function letRing(events: readonly Ev[], bars: readonly UnrolledBar[]): void {
  for (const list of byString(events).values()) {
    list.forEach((e, i) => {
      if (!e.flags.letRing || e.grace !== undefined) return;
      const end = e.tick + e.dur;
      const barEnd = bars[barIndexAt(bars, end - 1)]?.endTick ?? end;
      const next = list.slice(i + 1).find((n) => n.tick > e.tick);
      const target = Math.min(barEnd, next?.tick ?? barEnd);
      if (target > end) e.dur = target - e.tick;
    });
  }
}

/** Moves an event's start (and its first piece) to `tick`, keeping its end unless `dur` is given. */
function moveStart(e: Ev, tick: Tick, dur: Tick): void {
  const first = e.pieces[0];
  if (first !== undefined) {
    const firstEnd = first.start + first.span;
    first.start = tick;
    first.span = Math.max(0, firstEnd - tick);
  }
  if (e.vibrato !== undefined && e.vibrato.from < tick) e.vibrato.from = tick;
  e.tick = tick;
  e.dur = dur;
}

/**
 * Step 8: a run of k before-the-beat graces ends where its main beat starts, each grace 1/32 of
 * a quarter long, at most half the previous event on its string between them (that event is cut
 * back by string exclusivity). A run of on-the-beat graces starts on the beat and delays its
 * main beat by the same amount, at most half of the main beat. Graces with no room are dropped.
 */
function placeGraces(events: readonly Ev[]): void {
  const runs = new Map<string, Ev[]>();
  for (const e of events) {
    if (e.grace === undefined) continue;
    const list = runs.get(e.grace.run);
    if (list === undefined) runs.set(e.grace.run, [e]);
    else list.push(e);
  }
  const strings = byString(events);
  for (const graces of runs.values()) {
    const info = (graces[0] as Ev).grace as GraceInfo;
    const k = info.k;
    const at = info.at;
    let g = GRACE_TICKS;
    if (info.kind === "before") {
      for (const grace of graces) {
        const list = strings.get(grace.string) ?? [];
        const prev = list.filter((e) => e.grace === undefined && e.tick < at).pop();
        if (prev !== undefined && prev.tick + prev.dur > at - k * GRACE_TICKS) {
          g = Math.min(g, Math.floor(prev.dur / (2 * k)));
        }
      }
      g = Math.min(g, Math.floor(at / k));
      for (const grace of graces) {
        const j = (grace.grace as GraceInfo).j;
        if (g <= 0) grace.dropped = true;
        else moveStart(grace, at - (k - j) * g, g);
        setSpan(grace);
      }
    } else {
      const mains = events.filter((e) => !e.dropped && e.grace === undefined && e.beatKey === info.main && e.tick === at);
      for (const m of mains) g = Math.min(g, Math.floor(m.dur / (2 * k)));
      for (const grace of graces) {
        const j = (grace.grace as GraceInfo).j;
        if (g <= 0) grace.dropped = true;
        else moveStart(grace, at + j * g, g);
        setSpan(grace);
      }
      if (g > 0) for (const m of mains) moveStart(m, at + k * g, m.dur - k * g);
    }
  }
}

/** A grace's single piece spans the grace's placed length. */
function setSpan(e: Ev): void {
  const first = e.pieces[0];
  if (first !== undefined) {
    first.start = e.tick;
    first.span = e.dur;
  }
}

/**
 * Step 6: on each string a new event cuts the one still sounding (ties were merged already).
 * Of two events starting on one string at one tick the first written is kept. Events left with
 * no length are dropped.
 */
function exclusive(events: readonly Ev[]): void {
  for (const list of byString(events).values()) {
    let prev: Ev | undefined;
    for (const e of list) {
      if (e.dur <= 0) {
        e.dropped = true;
        continue;
      }
      if (prev !== undefined) {
        if (prev.tick === e.tick) {
          e.dropped = true;
          continue;
        }
        if (prev.tick + prev.dur > e.tick) prev.dur = e.tick - prev.tick;
      }
      prev = e;
    }
  }
}

/**
 * Step 4: hammer, pull, tap and slide links, and slides in and out. A slide whose span rounds to
 * no ticks (an event shorter than 2 ticks) is dropped rather than emitted with no length; a
 * legato destination still gets `via: 'slide'`, since it is still not picked.
 */
function links(events: readonly Ev[], map: TempoMap, inst: Instrument): void {
  for (const e of events) {
    if (e.tap) e.via = "tap";
    else if (e.orphanTie) e.via = "tie";
  }
  const span = (e: Ev, anchor: "start" | "end"): Tick => {
    const capped =
      anchor === "start"
        ? ticksFor(map, e.tick, SLIDE_SECONDS, "forward")
        : ticksFor(map, e.tick + e.dur, SLIDE_SECONDS, "backward");
    return Math.round(Math.min(QUARTER_OF * e.dur, capped));
  };
  const clampFret = (f: number): number => Math.max(0, Math.min(inst.frets, f));
  for (const list of byString(events).values()) {
    list.forEach((e, i) => {
      const dest = list[i + 1];
      if (e.link !== undefined && dest !== undefined) {
        if (e.link === "hammer" || e.link === "pull") {
          if (!dest.tap) dest.via = e.link;
        } else {
          const s = span(e, "end");
          if (s > 0) {
            e.slide = {
              fromFret: e.fret,
              toFret: dest.fret,
              startTick: e.dur - s,
              endTick: e.dur,
              kind: e.link === "slideLegato" ? "legato" : "shift",
            };
          }
          if (e.link === "slideLegato" && !dest.tap) dest.via = "slide";
        }
      }
      if (e.slide === undefined && e.slideOut !== undefined) {
        const s = span(e, "end");
        const to = clampFret(e.slideOut === "down" ? e.fret - SLIDE_IN_OUT_FRETS : e.fret + SLIDE_IN_OUT_FRETS);
        if (s > 0) e.slide = { fromFret: e.fret, toFret: to, startTick: e.dur - s, endTick: e.dur, kind: "out" };
      }
      if (e.slide === undefined && e.slideIn !== undefined) {
        const s = span(e, "start");
        const from = clampFret(e.slideIn === "below" ? e.fret - SLIDE_IN_OUT_FRETS : e.fret + SLIDE_IN_OUT_FRETS);
        if (s > 0) e.slide = { fromFret: from, toFret: e.fret, startTick: 0, endTick: s, kind: "in" };
      }
    });
  }
}

/** Value of a piecewise-linear curve at `tick` between two points. */
function lerp(a: { tick: Tick; semitones: number }, b: { tick: Tick; semitones: number }, tick: Tick): number {
  if (b.tick === a.tick) return b.semitones;
  return a.semitones + ((b.semitones - a.semitones) * (tick - a.tick)) / (b.tick - a.tick);
}

/**
 * Step 3: each note's bend points mapped across that note's own span inside the event and
 * joined, duplicates collapsed, then fitted to the event's final duration: a point at tick 0
 * (at the first value, so pre-bends start at their value), a point at the end (holding the last
 * value, or interpolated where the event was cut short). Absent when the pitch never moves.
 */
function pitchCurve(e: Ev): PitchCurve | undefined {
  const raw: { tick: Tick; semitones: number }[] = [];
  for (const piece of e.pieces) {
    if (piece.bend === undefined) continue;
    const sorted = [...piece.bend].sort((a, b) => a.at - b.at);
    for (const p of sorted) {
      raw.push({ tick: piece.start - e.tick + Math.round(p.at * piece.span), semitones: p.semitones });
    }
  }
  if (raw.length === 0 || raw.every((p) => p.semitones === 0)) return undefined;
  const end = e.dur;
  const pts: { tick: Tick; semitones: number }[] = [];
  const first = raw[0] as { tick: Tick; semitones: number };
  if (first.tick > 0) pts.push({ tick: 0, semitones: first.semitones });
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i] as { tick: Tick; semitones: number };
    const prev = raw[i - 1];
    if (p.tick < 0) continue;
    if (prev !== undefined && prev.tick < 0 && p.tick > 0) pts.push({ tick: 0, semitones: lerp(prev, p, 0) });
    if (p.tick > end) {
      const before = pts[pts.length - 1];
      if (before !== undefined && before.tick < end) pts.push({ tick: end, semitones: lerp(before, p, end) });
      break;
    }
    pts.push({ tick: p.tick, semitones: p.semitones });
  }
  if (pts.length === 0) return undefined;
  const last = pts[pts.length - 1] as { tick: Tick; semitones: number };
  if (last.tick < end) pts.push({ tick: end, semitones: last.semitones });
  if (pts[0]?.tick !== 0) pts.unshift({ tick: 0, semitones: pts[0]?.semitones ?? 0 });
  const points = pts.filter((p, i) => {
    const q = pts[i - 1];
    return q === undefined || q.tick !== p.tick || q.semitones !== p.semitones;
  });
  if (points.every((p) => p.semitones === 0)) return undefined;
  return { points };
}

/**
 * Compiles one track of a score into a deep-frozen `Timeline` (03 section 5.1): repeats
 * unrolled, tempo map and bar spans, one event per note with ties merged, bend curves, links and
 * slides, vibrato onsets, string exclusivity, let ring, grace notes, groups with strum order,
 * and chord spans from the file's chord symbols. Swing and triplet feel are applied to ticks.
 * Hand positions and fingering inference are left empty (`hands: []`); a file's own fingers are
 * carried with `fingerSource: "file"`. Never mutates `score`.
 *
 * Failures: `unknown-track`, `percussion-track`, and the unroll failures.
 * @public
 */
export function compile(score: Score, trackId: string, opts: CompileOptions = {}): Result<Timeline, CompileFailure> {
  const track = score.tracks.find((t) => t.id === trackId);
  if (track === undefined) return { ok: false, reason: "unknown-track", message: `no track with id ${trackId}` };
  if (track.isPercussion) return { ok: false, reason: "percussion-track", message: "a percussion track has no fret events" };
  const unrolled = unroll(score);
  if (!unrolled.ok) return unrolled;
  const ubars = unrolled.value.bars;
  const map = buildTempoMap(score, ubars);
  const inst = trackInstrument(track);

  const bars: BarSpan[] = ubars.map((u) => {
    const mb = score.masterBars[u.sourceBar];
    const span: BarSpan = {
      index: u.index,
      sourceBar: u.sourceBar,
      startTick: u.startTick,
      endTick: u.endTick,
      timeSig: mb ? [mb.timeSig[0], mb.timeSig[1]] : [4, 4],
    };
    if (mb?.section !== undefined) span.section = mb.section;
    return span;
  });

  const placed = placeBeats(score, track, ubars);
  const evs = emitEvents(placed);
  letRing(evs, ubars);
  placeGraces(evs);
  exclusive(evs);
  const live = evs.filter((e) => !e.dropped).sort((a, b) => a.tick - b.tick || a.string - b.string);
  links(live, map, inst);

  // Strum order (step 9): downstrokes reach the highest-numbered string first.
  const strummed = new Map<string, Ev[]>();
  for (const e of live) {
    if (e.strumDir === undefined) continue;
    const list = strummed.get(e.beatKey);
    if (list === undefined) strummed.set(e.beatKey, [e]);
    else list.push(e);
  }
  const strumOf = new Map<Ev, { dir: "down" | "up"; index: number; of: number }>();
  for (const list of strummed.values()) {
    const dir = (list[0] as Ev).strumDir as "down" | "up";
    const ordered = [...list].sort((a, b) => (dir === "down" ? b.string - a.string : a.string - b.string));
    ordered.forEach((e, index) => strumOf.set(e, { dir, index, of: ordered.length }));
  }

  const events: FretEvent[] = live.map((e) => {
    const ev: FretEvent = {
      id: `${e.tick}/${e.string}` as FretEventId,
      tick: e.tick,
      duration: e.dur,
      string: e.string,
      fret: e.fret,
      midi: e.midi,
      via: e.via,
      flags: e.flags,
      src: e.src,
    };
    if (e.finger !== undefined) {
      ev.finger = e.finger;
      ev.fingerSource = "file";
    }
    const pitch = pitchCurve(e);
    if (pitch !== undefined) ev.pitch = pitch;
    if (e.vibrato !== undefined) {
      const offset = Math.max(0, e.vibrato.from - e.tick);
      const rest = e.dur - offset;
      if (rest > 0) {
        const onset = Math.min(ticksFor(map, e.tick + offset, VIBRATO_ONSET_SECONDS, "forward"), QUARTER_OF * rest);
        ev.vibrato = { depth: e.vibrato.depth, startTick: offset + Math.round(onset) };
      }
    }
    if (e.slide !== undefined) ev.slide = e.slide;
    const strum = strumOf.get(e);
    if (strum !== undefined) ev.strum = strum;
    return ev;
  });

  const groups: EventGroup[] = [];
  events.forEach((e, i) => {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.tick === e.tick) last.events.push(i);
    else groups.push({ tick: e.tick, events: [i], bar: barIndexAt(ubars, e.tick) });
  });

  const endTick = unrolled.value.endTick;
  // Chord spans (step 10): each symbol on a non-grace beat runs to the next symbol or the end;
  // `placed` is in time order, so of several symbols at one tick the first written is kept.
  const marks: { tick: Tick; chord: ChordSymbol }[] = [];
  for (const p of placed) {
    if (p.grace !== undefined || p.beat.chord === undefined) continue;
    if (marks[marks.length - 1]?.tick === p.start) continue;
    marks.push({ tick: p.start, chord: p.beat.chord });
  }
  const chords: ChordSpan[] = marks.map((m, i) => ({
    startTick: m.tick,
    endTick: marks[i + 1]?.tick ?? endTick,
    chord: copy(m.chord),
    source: "file",
  }));

  const confidence: Confidence = opts.confidence
    ? { sequence: opts.confidence.sequence, timing: opts.confidence.timing, articulation: opts.confidence.articulation }
    : { sequence: 1, timing: 1, articulation: 1 };
  const timeline: Timeline = {
    ppq: PPQ,
    trackId: track.id,
    tempo: map,
    bars,
    events,
    groups,
    chords,
    hands: [],
    instrument: inst,
    endTick,
    confidence,
  };
  const key = score.masterBars.find((mb) => mb.key !== undefined)?.key;
  if (key !== undefined) timeline.key = copy(key);
  return { ok: true, value: deepFreeze(timeline) };
}

/** The highest open string of a bass is under this: a five-string's high C (48) is, a baritone guitar's is not. */
const BASS_TOP_MIDI = 50;

/** The hits of a percussion track in unrolled time, grace notes included. A note the file gives no key is left out. */
function drumHits(score: Score, track: Track, bars: readonly UnrolledBar[]): BandHit[] {
  const evs = emitEvents(placeBeats(score, track, bars));
  placeGraces(evs);
  return evs.filter((e) => !e.dropped && e.midi > 0).map((e) => ({ tick: e.tick, key: e.midi, accent: e.flags.accent, ghost: e.flags.ghost }));
}

/** What the sound of a fret event needs, and no more. */
function bandNote({ id, tick, duration, string, fret, midi, flags, pitch, vibrato, slide, strum }: FretEvent): BandNote {
  return {
    id,
    tick,
    duration,
    string,
    fret,
    midi,
    flags,
    ...(pitch === undefined ? {} : { pitch }),
    ...(vibrato === undefined ? {} : { vibrato }),
    ...(slide === undefined ? {} : { slide }),
    ...(strum === undefined ? {} : { strum }),
  };
}

/**
 * Every track of a score but `trackId`, made ready to sound along with it: the
 * pitched ones compiled as `compile` does, the drum tracks as hits. A track
 * with nothing in it, or one that does not compile, is left out; `undefined`
 * when no other track has a note. Never mutates `score`.
 * @public
 */
export function songBand(score: Score, trackId: string): SongBand | undefined {
  const others = score.tracks.filter((t) => t.id !== trackId);
  if (others.length === 0) return undefined;
  const unrolled = unroll(score);
  if (!unrolled.ok) return undefined;
  const band: SongBand = { tracks: [], drums: [] };
  for (const track of others) {
    if (track.isPercussion) {
      band.drums = band.drums.concat(drumHits(score, track, unrolled.value.bars));
      continue;
    }
    const made = compile(score, track.id);
    if (!made.ok || made.value.events.length === 0) continue;
    const bass = Math.max(...track.instrument.tuning) < BASS_TOP_MIDI;
    band.tracks.push({ voice: bass ? "bass" : "guitar", notes: made.value.events.map(bandNote) });
  }
  band.drums.sort((a, b) => a.tick - b.tick);
  return band.tracks.length === 0 && band.drums.length === 0 ? undefined : band;
}
