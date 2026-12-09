import type {
  EventGroup,
  FretEvent,
  FretboardFrame,
  HandPosition,
  Instrument,
  Key,
  Lens,
  LensTrack,
  PitchClass,
  ResolvedLensTrack,
  Timeline,
} from "@gt/contracts";
import { makeInstrument, TUNINGS } from "@gt/fretboard";
import { importScore } from "@gt/importers";
import { loadFixture } from "@gt/testkit";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers } from "@gt/timeline";
import { autoLens, resolveLens } from "../../src/resolve/index.js";

/** Everything `frameAt` needs for one piece. */
export interface Prepared {
  name: string;
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
  key: Key;
  frames: number[];
}

/**
 * Key of a timeline when the file has none: `detectKey` over the timeline's
 * pitch classes weighted by duration (02 section 5.3 item 4), best candidate.
 */
export function keyOf(timeline: Timeline, given: Key | undefined): Key {
  if (given !== undefined) return given;
  if (timeline.key !== undefined) return timeline.key;
  const pitchClasses: PitchClass[] = [];
  const weights: number[] = [];
  for (const e of timeline.events) {
    if (e.flags.dead) continue;
    pitchClasses.push((e.midi % 12) as PitchClass);
    weights.push(e.duration);
  }
  const found = detectKey({ kind: "pitch-classes", pitchClasses, weights });
  if (!found.ok) return { tonic: { letter: "C", accidental: 0 }, mode: "ionian" };
  const best = found.value[0];
  if (best === undefined) throw new Error("detectKey returned no candidate");
  return best.key;
}

/** The resolved markers of each segment of a lens track. */
export function resolveTrack(inst: Instrument, track: LensTrack): ResolvedLensTrack {
  return track.map((s) => {
    const r = resolveLens(inst, s.lens);
    if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
    return r.value;
  });
}

/**
 * The Play pipeline on a fixture, the one the golden frames are taken with:
 * import, compile, hand positions, inferred fingers, key (meta key, else the
 * file's key signature, else `detectKey`), `autoLens`, `resolveLens` per
 * segment.
 */
export function prepare(name: string): Prepared {
  const fixture = loadFixture(name);
  const imported = importScore(new TextEncoder().encode(fixture.source), { filename: `${name}.atex` });
  if (!imported.ok) throw new Error(`import failed: ${imported.reason}`);
  const score = imported.value.score;
  const trackId = score.tracks[fixture.meta.track]?.id ?? imported.value.report.defaultTrackId;
  if (trackId === null || trackId === undefined) throw new Error("no track");
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new Error(`compile failed: ${compiled.reason}`);
  const hands = handPositions(compiled.value);
  const timeline = inferFingers({ ...compiled.value, hands }, hands);
  const key = keyOf(timeline, fixture.meta.key);
  const track = autoLens(timeline, key);
  return {
    name,
    timeline,
    track,
    resolved: resolveTrack(timeline.instrument, track),
    key,
    frames: fixture.meta.frames.map((f) => f.tick),
  };
}

/** The golden serialisation: 2-space JSON of the frame plus a final newline. */
export function serialise(frame: FretboardFrame): string {
  return `${JSON.stringify(frame, null, 2)}\n`;
}

export function std(): Instrument {
  const r = makeInstrument(TUNINGS.standard.tuning, 0, 24);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}

export const B_MINOR: Key = { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" };

/** B minor pentatonic box 1, the lens of the bend examples. */
export function box1Lens(): Lens {
  return {
    key: B_MINOR,
    scale: "minor-pentatonic",
    position: { system: "box", id: "box-1" },
    degreesRelativeTo: "key",
    labels: "degree",
    colorBy: "role",
    ghosts: false,
  };
}

/** Ticks in a 4/4 bar at 960 per quarter. */
export const BAR = 3840;

/** A note for {@link synth}: required placement plus any event fields. */
export type NoteSpec = Pick<FretEvent, "tick" | "duration" | "string" | "fret"> & Partial<FretEvent>;

/**
 * A hand-built timeline in 4/4 at `bpm` (default 120) in standard tuning:
 * events sorted by tick then string, grouped by start tick, `bars` bars long
 * (default: enough to hold the notes).
 */
export function synth(
  notes: readonly NoteSpec[],
  opts: { bpm?: number; bars?: number; hands?: HandPosition[] } = {},
): Timeline {
  const inst = std();
  const events: FretEvent[] = [...notes]
    .sort((a, b) => a.tick - b.tick || a.string - b.string)
    .map((n) => ({
      id: `${n.tick}/${n.string}`,
      midi: (inst.tuning[n.string - 1] as number) + inst.capo + n.fret,
      via: "pick",
      flags: { palmMute: false, letRing: false, dead: false, ghost: false, staccato: false, accent: 0 },
      src: { bar: Math.floor(n.tick / BAR), voice: 0, beat: 0 },
      ...n,
    }));
  const groups: EventGroup[] = [];
  events.forEach((e, i) => {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.tick === e.tick) last.events.push(i);
    else groups.push({ tick: e.tick, events: [i], bar: Math.floor(e.tick / BAR) });
  });
  const end = events.reduce((m, e) => Math.max(m, e.tick + e.duration), 0);
  const bars = opts.bars ?? Math.max(1, Math.ceil(end / BAR));
  return {
    ppq: 960,
    trackId: "t0",
    tempo: { points: [{ tick: 0, bpm: opts.bpm ?? 120, seconds: 0 }] },
    bars: Array.from({ length: bars }, (_, i) => ({
      index: i,
      sourceBar: i,
      startTick: i * BAR,
      endTick: (i + 1) * BAR,
      timeSig: [4, 4] as [number, number],
    })),
    events,
    groups,
    chords: [],
    hands: opts.hands ?? [],
    instrument: inst,
    key: B_MINOR,
    endTick: bars * BAR,
    confidence: { sequence: 1, timing: 1, articulation: 1 },
  };
}

/** A one-segment lens track over the whole timeline with `lens`, and its resolved markers. */
export function oneSegment(timeline: Timeline, lens: Lens = box1Lens()): { track: LensTrack; resolved: ResolvedLensTrack } {
  const track: LensTrack = [{ startTick: 0, endTick: timeline.endTick, lens, title: "test lens", pinned: false }];
  return { track, resolved: resolveTrack(timeline.instrument, track) };
}

/** Position key for comparisons. */
export const at = (p: { string: number; fret: number }): string => `${p.string}:${p.fret}`;
