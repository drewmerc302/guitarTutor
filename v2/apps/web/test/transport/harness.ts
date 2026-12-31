/**
 * Shared test harness for the transport runtime: a mocked world (audio clock,
 * interval timers, requestAnimationFrame, page visibility), a recording fake
 * sink with a ledger of what is still scheduled, and real timelines compiled
 * from the engine fixtures.
 */

import { readFileSync } from "node:fs";
import type { AudioEvent, FretEventId, Timeline } from "@gt/contracts";
import { prepare, type Prepared } from "../../../cli/src/pipeline";
import {
  createRuntime,
  type Runtime,
  type RuntimeClock,
  type RuntimeDeps,
  type RuntimeOptions,
  type SchedulerSink,
} from "../../src/transport";
import type { Mix } from "../../src/audio";

const prepared = new Map<string, Prepared>();

/** The golden pipeline for one fixture (track and key from its meta.json). */
export function fixture(name: string): Prepared {
  const hit = prepared.get(name);
  if (hit !== undefined) return hit;
  const dir = new URL(`../../../../fixtures/${name}/`, import.meta.url);
  const meta = JSON.parse(readFileSync(new URL("meta.json", dir), "utf8")) as { track: number; key?: Prepared["key"] };
  const bytes = new Uint8Array(readFileSync(new URL("source.atex", dir)));
  const p = prepare(bytes, `${name}.atex`, meta.track, meta.key);
  prepared.set(name, p);
  return p;
}

/** The unrolled start tick an event id carries (`"<tick>/<string>"`). */
export function tickOfId(id: FretEventId): number {
  return Number(id.split("/")[0]);
}

interface IntervalTimer {
  fn: () => void;
  ms: number;
  due: number;
}

/**
 * A mocked clock world. Audio context time is `base + perf / 1000`; intervals
 * fire at their period; requestAnimationFrame callbacks fire at the next
 * vsync (every `frameMs`, so 60 Hz by default). `advance` runs everything
 * that falls due, in time order, intervals before frames at the same instant.
 */
export class FakeWorld {
  /** performance.now(), ms. */
  perf = 5000;
  /** Context time at perf 0. */
  readonly base = 12.5;
  hidden = false;
  /** The device latency estimate the runtime reads, seconds. */
  latency = 0.04;
  /** What getOutputTimestamp implies (currentTime minus heard time), seconds; undefined: the browser has no getOutputTimestamp. */
  stampLatency: number | undefined = 0.04;
  frameMs = 1000 / 60;
  /** The context clock steps in blocks of this many seconds (an audio callback's buffer); 0: continuous. */
  quantum = 0;
  /** Seconds added to the context clock (a hiccup of the audio thread). */
  skew = 0;
  /** Context seconds per wall second (1 plus the clock drift). */
  rate = 1;
  /** While hidden, intervals fire at most once a second (browser background throttling). */
  throttleHidden = false;
  private lastFrame = Number.NEGATIVE_INFINITY;
  private nextId = 1;
  private readonly intervals = new Map<number, IntervalTimer>();
  private readonly frames = new Map<number, (ts: number) => void>();
  private readonly visibility = new Set<() => void>();

  readonly now = (): number => {
    const t = this.base + (this.perf / 1000) * this.rate + this.skew;
    return this.quantum > 0 ? Math.floor(t / this.quantum) * this.quantum : t;
  };

  /** The period an interval of `ms` really runs at right now. */
  private period(ms: number): number {
    return this.hidden && this.throttleHidden ? Math.max(ms, 1000) : ms;
  }

  /** Hides or shows the page: with `throttleHidden` the intervals slow down, and the visibility listeners fire. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    for (const t of this.intervals.values()) {
      // Hidden: the next tick comes a second after the last one. Visible: the normal period again.
      t.due = hidden && this.throttleHidden ? t.due - t.ms + Math.max(t.ms, 1000) : Math.min(t.due, this.perf + t.ms);
    }
    for (const listener of [...this.visibility]) listener();
  }

  /** The visibility subscription the runtime and the scheduler take as a dependency. */
  readonly onVisibilityChange = (listener: () => void): (() => void) => {
    this.visibility.add(listener);
    return () => {
      this.visibility.delete(listener);
    };
  };

  /** Number of visibility listeners that are subscribed. */
  visibilityListeners(): number {
    return this.visibility.size;
  }

  readonly clock: RuntimeClock = {
    now: this.now,
    perfNow: () => this.perf,
    outputLatency: () => this.latency,
    outputTimestamp: () =>
      this.stampLatency === undefined
        ? undefined
        : { contextTime: this.now() - this.stampLatency, performanceTime: this.perf },
  };

  setInterval = (fn: () => void, ms: number): number => {
    const id = this.nextId++;
    this.intervals.set(id, { fn, ms, due: this.perf + this.period(ms) });
    return id;
  };

  clearInterval = (handle: unknown): void => {
    this.intervals.delete(handle as number);
  };

  requestFrame = (cb: (ts: number) => void): number => {
    const id = this.nextId++;
    this.frames.set(id, cb);
    return id;
  };

  cancelFrame = (handle: unknown): void => {
    this.frames.delete(handle as number);
  };

  /** Periods (ms) of the intervals that are running. */
  intervalPeriods(): number[] {
    return [...this.intervals.values()].map((t) => t.ms);
  }

  /** Number of intervals and pending animation frames. */
  pending(): { intervals: number; frames: number } {
    return { intervals: this.intervals.size, frames: this.frames.size };
  }

  /** A stall: time passes with no timer or frame firing (a busy main thread). */
  stall(ms: number): void {
    this.perf += ms;
    for (const t of this.intervals.values()) t.due = this.perf + this.period(t.ms);
  }

  /** The next vsync at or after now that has not fired a frame yet. */
  private nextVsync(): number {
    const v = Math.ceil(this.perf / this.frameMs - 1e-9) * this.frameMs;
    return v <= this.lastFrame + 1e-6 ? v + this.frameMs : v;
  }

  /** Moves time forward by `ms`, firing what falls due. */
  advance(ms: number): void {
    const end = this.perf + ms;
    for (;;) {
      let due = Number.POSITIVE_INFINITY;
      let kind: "interval" | "frame" | undefined;
      let which = 0;
      for (const [id, t] of this.intervals) {
        if (t.due < due) {
          due = t.due;
          kind = "interval";
          which = id;
        }
      }
      if (this.frames.size > 0) {
        const vsync = this.nextVsync();
        if (vsync < due) {
          due = vsync;
          kind = "frame";
        }
      }
      if (kind === undefined || due > end) {
        this.perf = end;
        return;
      }
      this.perf = Math.max(this.perf, due);
      if (kind === "interval") {
        const t = this.intervals.get(which);
        if (t !== undefined) {
          t.due += this.period(t.ms);
          t.fn();
        }
      } else {
        const callbacks = [...this.frames.values()];
        this.frames.clear();
        this.lastFrame = this.perf;
        for (const cb of callbacks) cb(this.perf);
      }
    }
  }

  /** Advances by seconds. */
  seconds(s: number): void {
    this.advance(s * 1000);
  }

  deps(sink: SchedulerSink): RuntimeDeps {
    return {
      clock: this.clock,
      sink,
      setInterval: this.setInterval,
      clearInterval: this.clearInterval,
      requestFrame: this.requestFrame,
      cancelFrame: this.cancelFrame,
      isHidden: () => this.hidden,
      onVisibilityChange: this.onVisibilityChange,
    };
  }
}

/** One thing handed to the sink. */
export type SinkCall =
  | { kind: "schedule"; at: number; origin: number; events: AudioEvent[]; strumOf?: unknown; metronome?: boolean; balance?: boolean }
  | { kind: "stopAll"; at: number; arg: number | undefined }
  | { kind: "cancelAfter"; at: number; time: number };

/** A voice the fake sink still holds. */
export interface Voice {
  /** Context start time (`origin + event.time`). */
  start: number;
  origin: number;
  event: AudioEvent;
  /** Context time of the schedule call that created it. */
  scheduledAt: number;
}

/**
 * A recording fake sink. `voices` is a ledger of what would still sound or
 * start: `cancelAfter(t)` drops voices that start at or after `t`;
 * `stopAll(t)` drops voices that start at or after `t` too (the real sink also
 * fades the ones sounding, which the ledger does not model).
 */
export class RecordingSink implements SchedulerSink {
  readonly calls: SinkCall[] = [];
  voices: Voice[] = [];
  /** Events handed over that start more than 20 ms before the call (the real sink would skip them). */
  late: Voice[] = [];

  /** The levels of the band, as they were set last. */
  mix: Mix | undefined;

  constructor(private readonly now: () => number) {}

  setMix(mix: Mix): void {
    this.mix = mix;
  }

  schedule(events: readonly AudioEvent[], origin: number, options?: { strumOf?: unknown; metronome?: boolean; balance?: boolean }): void {
    const at = this.now();
    this.calls.push({ kind: "schedule", at, origin, events: [...events], strumOf: options?.strumOf, metronome: options?.metronome === true, balance: options?.balance === true });
    for (const event of events) {
      const voice = { start: origin + event.time, origin, event, scheduledAt: at };
      this.voices.push(voice);
      if (voice.start < at - 0.02) this.late.push(voice);
    }
  }

  stopAll(atCtxTime?: number): void {
    const at = atCtxTime ?? this.now();
    this.calls.push({ kind: "stopAll", at: this.now(), arg: atCtxTime });
    this.voices = this.voices.filter((v) => v.start < at);
  }

  cancelAfter(ctxTime: number): void {
    this.calls.push({ kind: "cancelAfter", at: this.now(), time: ctxTime });
    this.voices = this.voices.filter((v) => v.start < ctxTime);
  }

  schedules(): Extract<SinkCall, { kind: "schedule" }>[] {
    return this.calls.filter((c): c is Extract<SinkCall, { kind: "schedule" }> => c.kind === "schedule");
  }

  /** Every event handed to `schedule` in order, with its context start. */
  handedOver(): { start: number; origin: number; event: AudioEvent }[] {
    return this.schedules().flatMap((c) => c.events.map((event) => ({ start: c.origin + event.time, origin: c.origin, event })));
  }

  clear(): void {
    this.calls.length = 0;
    this.voices = [];
    this.late = [];
  }
}

/** A runtime on a fake world and a recording sink. */
export interface Rig {
  world: FakeWorld;
  sink: RecordingSink;
  runtime: Runtime;
  piece: Prepared;
  timeline: Timeline;
}

/** Builds a rig for a fixture (or no piece). */
export function rig(name: string | undefined, settings?: Partial<RuntimeOptions>, world = new FakeWorld()): Rig {
  const sink = new RecordingSink(world.now);
  const piece = name === undefined ? undefined : fixture(name);
  const runtime = createRuntime(world.deps(sink), piece, settings);
  return { world, sink, runtime, piece: piece as Prepared, timeline: (piece as Prepared | undefined)?.timeline as Timeline };
}

/** The guitar events of the voices that still start at or after `time`. */
export const guitarVoices = (voices: readonly Voice[]): Voice[] => voices.filter((v) => v.event.voice === "guitar");
