import type {
  AudioEvent,
  AudioSources,
  BackingPlan,
  FretEvent,
  FretboardFrame,
  Key,
  LensTrack,
  PitchAutomation,
  PitchClass,
  ResolvedLensTrack,
  Timeline,
} from "@gt/contracts";
import { importScore } from "@gt/importers";
import { autoLens, frameAt, resolveLens } from "@gt/lens";
import { loadFixture } from "@gt/testkit";
import { detectKey } from "@gt/theory";
import { compile, handPositions, inferFingers, ticksToSeconds } from "@gt/timeline";

/** Everything `frameAt` needs for one piece, plus the timeline the audio plan reads. */
export interface Prepared {
  name: string;
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
}

function keyOf(timeline: Timeline, given: Key | undefined): Key {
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
  const best = found.ok ? found.value[0] : undefined;
  return best === undefined ? { tonic: { letter: "C", accidental: 0 }, mode: "ionian" } : best.key;
}

/**
 * The pipeline the lens goldens use: import, compile, hand positions,
 * inferred fingers, key, `autoLens`, `resolveLens` per segment.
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
  const track = autoLens(timeline, keyOf(timeline, fixture.meta.key));
  const resolved: ResolvedLensTrack = track.map((s) => {
    const r = resolveLens(timeline.instrument, s.lens);
    if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
    return r.value;
  });
  return { name, timeline, track, resolved };
}

/** The frame at a (possibly fractional) tick, lookahead off. */
export function frameOf(p: Prepared, tick: number): FretboardFrame {
  return frameAt(p.timeline, p.track, p.resolved, tick, { lookahead: "off" });
}

/** A timeline with some events replaced. */
export function withEvents(t: Timeline, f: (e: FretEvent) => FretEvent): Timeline {
  return { ...t, events: t.events.map(f) };
}

/** Value of an automation at `time` seconds after the event start: linear, right-continuous at steps, flat outside. */
export function sampleAutomation(a: PitchAutomation, time: number): number {
  const pts = a.points;
  let k = -1;
  for (let i = 0; i < pts.length; i++) {
    if ((pts[i] as { time: number }).time <= time) k = i;
    else break;
  }
  const p = pts[Math.max(0, k)];
  if (p === undefined) return 0;
  const q = pts[k + 1];
  if (k < 0 || q === undefined) return p.semitones;
  return p.semitones + ((q.semitones - p.semitones) * (time - p.time)) / (q.time - p.time);
}

/** Seconds at speed 1 between the starts of two ticks. */
export function secondsBetween(t: Timeline, from: number, to: number): number {
  return ticksToSeconds(t.tempo, to) - ticksToSeconds(t.tempo, from);
}

/** A playback time past every event of a timeline at `speed` (plus a margin for count-in and the tail). */
export function horizon(t: Timeline, speed: number): number {
  return ticksToSeconds(t.tempo, t.endTick) / speed + 10;
}

/** A small two-bar 4/4 backing plan: kick and hat hits, a bass note per bar. */
export function backingPlan(): BackingPlan {
  const bar = 3840;
  return {
    ppq: 960,
    meter: [4, 4],
    bars: 2,
    drums: [
      { tick: 0, piece: "kick", velocity: 1 },
      { tick: 0, piece: "hat", velocity: 0.5 },
      { tick: 960, piece: "snare", velocity: 0.75 },
      { tick: 1920, piece: "kick", velocity: 0.8 },
      { tick: 2880, piece: "snare", velocity: 0.75 },
      { tick: bar, piece: "kick", velocity: 1 },
      { tick: bar + 1440, piece: "hat", velocity: 0.5 },
      { tick: bar + 2880, piece: "snare", velocity: 0.95 },
    ],
    comping: [
      { tick: 0, duration: 960, dir: "down", strike: "full", midi: [40, 47, 52, 56, 59, 64], velocity: 0.8 },
      { tick: 1920, duration: 480, dir: "up", strike: "light", midi: [64, 59, 56, 52], velocity: 0.5 },
      { tick: bar + 960, duration: 960, dir: "down", strike: "full", midi: [45, 52, 57, 61, 64], velocity: 0.8 },
    ],
    bass: [
      { tick: 0, duration: 1920, midi: 40, velocity: 0.9 },
      { tick: 1920, duration: 1920, midi: 43, velocity: 0.75 },
      { tick: bar, duration: 3840, midi: 45, velocity: 0.75 },
    ],
  };
}

export function sourcesOf(timeline: Timeline, extra: Partial<AudioSources> = {}): AudioSources {
  return { timeline, speed: 1, ...extra };
}

/** Events sorted the way `planWindow` promises: by time (ties keep voice order). */
export function isTimeSorted(events: readonly AudioEvent[]): boolean {
  for (let i = 1; i < events.length; i++) {
    if ((events[i] as AudioEvent).time < (events[i - 1] as AudioEvent).time) return false;
  }
  return true;
}
