import type { EventGroup, Finger, FretEvent, Instrument, Score, Timeline } from "@gt/contracts";
import { importScore } from "@gt/importers";
import { loadFixture } from "@gt/testkit";
import { compile } from "../../src/compile/index.js";

/** Ticks per step of a hand-built line (an eighth note). */
export const STEP = 480;
const BAR = 1920;

export const STANDARD: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

/** One note of a hand-built line: string, fret and optional articulation. */
export interface NoteSpec {
  s: number;
  f: number;
  bend?: boolean;
  tap?: boolean;
  /** A file-supplied fingering. */
  finger?: Finger;
}

/** A step: one note or several starting together. */
export type Step = NoteSpec | NoteSpec[];

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** Shorthand for a note. */
export function n(s: number, f: number, extra: Omit<NoteSpec, "s" | "f"> = {}): NoteSpec {
  return { s, f, ...extra };
}

/**
 * A deep-frozen timeline with one group per step, each step `STEP` ticks long, starting at tick 0.
 * Frozen so that any mutation by the code under test throws.
 */
export function line(steps: readonly Step[], inst: Instrument = STANDARD): Timeline {
  const events: FretEvent[] = [];
  const groups: EventGroup[] = [];
  steps.forEach((step, beat) => {
    const tick = beat * STEP;
    const notes = (Array.isArray(step) ? [...step] : [step]).sort((a, b) => a.s - b.s);
    const indices: number[] = [];
    for (const nt of notes) {
      const e: FretEvent = {
        id: `${tick}/${nt.s}`,
        tick,
        duration: STEP,
        string: nt.s,
        fret: nt.f,
        midi: (inst.tuning[nt.s - 1] as number) + inst.capo + nt.f,
        via: nt.tap === true ? "tap" : "pick",
        flags: { palmMute: false, letRing: false, dead: false, ghost: false, staccato: false, accent: 0 },
        src: { bar: Math.floor(tick / BAR), voice: 0, beat },
      };
      if (nt.bend === true) {
        e.pitch = {
          points: [
            { tick: 0, semitones: 0 },
            { tick: STEP / 2, semitones: 2 },
            { tick: STEP, semitones: 2 },
          ],
        };
      }
      if (nt.finger !== undefined) {
        e.finger = nt.finger;
        e.fingerSource = "file";
      }
      indices.push(events.length);
      events.push(e);
    }
    groups.push({ tick, events: indices, bar: Math.floor(tick / BAR) });
  });
  const barCount = Math.max(1, Math.ceil((steps.length * STEP) / BAR));
  const bars = Array.from({ length: barCount }, (_, i) => ({
    index: i,
    sourceBar: i,
    startTick: i * BAR,
    endTick: (i + 1) * BAR,
    timeSig: [4, 4] as [number, number],
  }));
  const tl: Timeline = {
    ppq: 960,
    trackId: "t0",
    tempo: { points: [{ tick: 0, bpm: 120, seconds: 0 }] },
    bars,
    events,
    groups,
    chords: [],
    hands: [],
    instrument: inst,
    endTick: barCount * BAR,
    confidence: { sequence: 1, timing: 1, articulation: 1 },
  };
  return deepFreeze(tl);
}

/** The event with the given id, or a loud failure. */
export function eventById(tl: Timeline, id: string): FretEvent {
  const e = tl.events.find((x) => x.id === id);
  if (e === undefined) throw new Error(`no event ${id}; have ${tl.events.map((x) => x.id).join(", ")}`);
  return e;
}

/** Imports and compiles a fixture's track (meta.json `track`, else the report's default). */
export function compileFixture(name: string): Timeline {
  const fixture = loadFixture(name);
  const imported = importScore(new TextEncoder().encode(fixture.source), { filename: `${name}.atex` });
  if (!imported.ok) throw new Error(`fixture ${name}: import failed (${imported.reason})`);
  const score: Score = imported.value.score;
  const trackId = score.tracks[fixture.meta.track]?.id ?? imported.value.report.defaultTrackId;
  if (trackId === null || trackId === undefined) throw new Error(`fixture ${name}: no track`);
  const compiled = compile(score, trackId);
  if (!compiled.ok) throw new Error(`fixture ${name}: compile failed (${compiled.reason})`);
  return compiled.value;
}
