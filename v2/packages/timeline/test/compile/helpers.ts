import type {
  Beat,
  BendPoint,
  Feel,
  FretEvent,
  Instrument,
  MasterBar,
  Note,
  Score,
  ScoreEvent,
  ScoreFromEventsMeta,
  Timeline,
  Track,
} from "@gt/contracts";
import { importScore } from "@gt/importers";
import { scoreFromEvents } from "@gt/score";
import { loadFixture, rng } from "@gt/testkit";
import type { ExpectedTimeline } from "@gt/testkit";
import { compile } from "../../src/compile/index.js";

export const Q = 960;
export const E8 = 480;
export const S16 = 240;

export const STANDARD: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

/** A fixture's score and the id of the track TL-1 compiles (meta.json `track`, else the report's default). */
export function fixtureScore(name: string): { score: Score; trackId: string } {
  const fixture = loadFixture(name);
  const result = importScore(new TextEncoder().encode(fixture.source), { filename: `${name}.atex` });
  if (!result.ok) throw new Error(`fixture ${name}: import failed (${result.reason})`);
  const { score, report } = result.value;
  const byIndex = score.tracks[fixture.meta.track]?.id;
  const trackId = byIndex ?? report.defaultTrackId;
  if (trackId === null || trackId === undefined) throw new Error(`fixture ${name}: no track to compile`);
  return { score, trackId };
}

/** Compiles a timeline, failing loudly with the failure code. */
export function compileOk(score: Score, trackId: string): Timeline {
  const result = compile(score, trackId);
  if (!result.ok) throw new Error(`compile failed: ${result.reason} ${result.message ?? ""}`);
  return result.value;
}

/** Compiles a fixture's default track. */
export function compileFixture(name: string): Timeline {
  const { score, trackId } = fixtureScore(name);
  return compileOk(score, trackId);
}

/**
 * The part of a timeline that `expected.events.json` pins. The file stores the tempo map as its
 * bare `TempoPoint[]` (`Timeline.tempo.points`); every other field is compared as it is. The
 * file has no `groups` key only if a fixture omits it (none does), in which case groups are
 * left out of the comparison.
 */
export function projectTimeline(tl: Timeline, expected: ExpectedTimeline): ExpectedTimeline {
  const out: ExpectedTimeline = {
    ppq: tl.ppq,
    instrument: tl.instrument,
    tempo: tl.tempo.points,
    bars: tl.bars,
    events: tl.events,
  };
  if (expected.groups !== undefined) out.groups = tl.groups;
  return out;
}

/** A plain note with every flag off. */
export function note(string: number, fret: number, extra: Partial<Note> = {}, inst: Instrument = STANDARD): Note {
  return {
    string,
    fret,
    midi: (inst.tuning[string - 1] as number) + inst.capo + fret,
    palmMute: false,
    letRing: false,
    dead: false,
    ghost: false,
    staccato: false,
    accent: 0,
    tap: false,
    ...extra,
  };
}

/** Builds a generated score, failing loudly. */
export function buildScore(events: ScoreEvent[], meta: Partial<ScoreFromEventsMeta> = {}): Score {
  const result = scoreFromEvents(events, {
    title: "generated",
    instrument: STANDARD,
    timeSig: [4, 4],
    bpm: 120,
    generator: "events",
    ...meta,
  });
  if (!result.ok) throw new Error(`scoreFromEvents failed: ${result.reason} ${result.message}`);
  return result.value;
}

const BENDS: BendPoint[][] = [
  [
    { at: 0, semitones: 0 },
    { at: 0.5, semitones: 2 },
    { at: 1, semitones: 2 },
  ],
  [
    { at: 0, semitones: 2 },
    { at: 1, semitones: 0 },
  ],
  [
    { at: 0, semitones: 0 },
    { at: 0.3, semitones: 1 },
    { at: 0.6, semitones: 1 },
    { at: 1, semitones: 0 },
  ],
];

/** A beat with no flags; `extra` overrides any field. */
export function beat(tick: number, duration: number, notes: Note[], extra: Partial<Beat> = {}): Beat {
  return { tick, duration, notes, rest: notes.length === 0, ...extra };
}

/**
 * A hand-built one-track score: `bars[i]` is the voices of bar i, `master[i]` overrides master
 * bar i (default 4/4, bar 0 at 120 bpm). The track id is "t".
 */
export function handScore(
  bars: Beat[][][],
  master: Partial<MasterBar>[] = [],
  inst: Instrument = STANDARD,
): Score {
  return {
    title: "hand",
    tracks: [{ id: "t", name: "t", instrument: inst, bars: bars.map((voices) => ({ voices })), isPercussion: false }],
    masterBars: bars.map((_, i) => ({
      timeSig: [4, 4],
      tempoChanges: i === 0 ? [{ tick: 0, bpm: 120 }] : [],
      ...master[i],
    })),
    source: { kind: "generated", generator: "events" },
  };
}

const FEEL_KINDS: Feel[] = ["triplet-8th", "triplet-16th", "dotted-8th", "dotted-16th", "scottish-8th", "scottish-16th"];

/**
 * A random single-track score from a seed: non-overlapping beats of one to three notes with
 * random techniques (let ring, links, slides in and out, bends, vibrato, taps, strums, graces
 * before and on the beat), over one to four bars at a random tempo and time signature. On top of
 * that: tied notes (true ties to the previous adjacent beat, and orphan ties), a second voice in
 * some bars (which may collide with the first), tempo changes at bar starts and mid-bar, and
 * random swing or triplet feel per bar.
 */
export function randomScore(seed: number): Score {
  const r = rng(seed ^ 0x5bd1e995);
  const score = structuredClone(randomScoreBase(seed));
  const track = score.tracks[0] as Track;
  score.masterBars.forEach((mb, bi) => {
    const len = (mb.timeSig[0] * 3840) / mb.timeSig[1];
    if (r.next() < 0.4) mb.tempoChanges = [...mb.tempoChanges, { tick: 0, bpm: r.int(40, 240) }];
    if (r.next() < 0.3) mb.tempoChanges = [...mb.tempoChanges, { tick: r.int(1, len - 1), bpm: r.int(40, 240) }];
    if (r.next() < 0.4) mb.tripletFeel = r.pick(FEEL_KINDS);
    const bar = track.bars[bi];
    if (bar === undefined) return;
    const voice = bar.voices[0] ?? [];
    voice.forEach((b, i) => {
      const prev = voice[i - 1];
      if (b.grace !== undefined || prev === undefined || prev.grace !== undefined) return;
      b.notes.forEach((n, ni) => {
        const tied = prev.notes.find((p) => p.string === n.string);
        if (tied !== undefined && prev.tick + prev.duration === b.tick && r.next() < 0.3) {
          const next: Note = { ...n, fret: tied.fret, midi: tied.midi, tieFrom: { bar: bi, voice: 0, beat: i - 1, string: n.string } };
          b.notes[ni] = next;
        } else if (r.next() < 0.05) {
          b.notes[ni] = { ...n, tieFrom: { bar: bi, voice: 0, beat: Math.max(0, i - 1), string: n.string } };
        }
      });
    });
    if (r.next() < 0.4) {
      const second: Beat[] = [];
      let t = 0;
      while (t < len) {
        const d = Math.min(r.pick([S16, E8, Q, 2 * Q]), len - t);
        const notes = r.next() < 0.3 ? [] : [note(r.int(1, 6), r.int(0, 15), r.next() < 0.3 ? { letRing: true } : {})];
        second.push(beat(t, d, notes));
        t += d;
      }
      bar.voices = [voice, second];
    }
  });
  return score;
}

function randomScoreBase(seed: number): Score {
  const r = rng(seed);
  const sig = r.pick([[4, 4], [3, 4], [6, 8]] as const);
  const len = (sig[0] * 3840) / sig[1];
  const nBars = r.int(1, 4);
  const end = nBars * len;
  const events: ScoreEvent[] = [];
  let t = 0;
  for (;;) {
    t += r.pick([0, 0, 0, S16, E8]);
    if (t >= end) break;
    const d = Math.min(r.pick([S16 / 2, S16, E8, Q, 2 * Q, len + Q]), end - t);
    const count = r.int(1, 3);
    const strings = new Set<number>();
    while (strings.size < count) strings.add(r.int(1, 6));
    const notes = [...strings].map((s) => {
      const extra: Partial<Note> = {};
      if (r.next() < 0.2) extra.letRing = true;
      if (r.next() < 0.2) extra.link = r.pick(["hammer", "pull", "slideLegato", "slideShift"] as const);
      if (r.next() < 0.1) extra.slideIn = r.pick(["below", "above"] as const);
      if (r.next() < 0.1) extra.slideOut = r.pick(["up", "down"] as const);
      if (r.next() < 0.15) extra.bend = { kind: "custom", points: r.pick(BENDS) };
      if (r.next() < 0.15) extra.vibrato = r.pick(["slight", "wide"] as const);
      if (r.next() < 0.1) extra.tap = true;
      return note(s, r.int(0, 15), extra);
    });
    if (r.next() < 0.15) {
      const graceNotes = [note(notes[0]?.string ?? 1, r.int(0, 15))];
      events.push({ tick: t, duration: 0, notes: graceNotes, grace: r.pick(["before", "on"] as const) });
    }
    const ev: ScoreEvent = { tick: t, duration: d, notes };
    if (count > 1 && r.next() < 0.3) ev.strum = { dir: r.pick(["down", "up"] as const), spread: 0 };
    events.push(ev);
    t += d;
  }
  return buildScore(events, { timeSig: [sig[0], sig[1]], bars: nBars, bpm: r.int(40, 240) });
}

/** Asserts that events are sorted by tick (then string) and that no two overlap on one string. */
export function sortedAndExclusive(events: readonly FretEvent[]): string | null {
  for (let i = 1; i < events.length; i++) {
    const a = events[i - 1] as FretEvent;
    const b = events[i] as FretEvent;
    if (b.tick < a.tick || (b.tick === a.tick && b.string <= a.string)) return `events ${a.id} and ${b.id} out of order`;
  }
  const lastEnd = new Map<number, FretEvent>();
  for (const e of events) {
    if (e.duration <= 0) return `event ${e.id} has duration ${e.duration}`;
    const prev = lastEnd.get(e.string);
    if (prev && prev.tick + prev.duration > e.tick) return `events ${prev.id} and ${e.id} overlap on string ${e.string}`;
    lastEnd.set(e.string, e);
  }
  return null;
}
