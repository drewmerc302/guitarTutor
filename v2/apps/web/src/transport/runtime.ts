/**
 * The transport runtime (02 sections 5.4 and 7, WP-42): the one place in the
 * browser that owns time.
 *
 * One transport (the pure reducer from `@gt/timeline`) is bound to
 * `AudioContext.currentTime`. Every action carries the context time at which
 * it happens; sound-starting actions (play, seek, step) start
 * {@link START_LEAD_SECONDS} later so the first events are scheduled ahead.
 * A look-ahead {@link createScheduler scheduler} feeds `@gt/audioplan` plans
 * to the sink; one `requestAnimationFrame` loop turns the audio clock into a
 * position, a `FretboardFrame` and a camera and publishes them.
 *
 * Two clocks, one mapping. The audio side lives in context time: the
 * transport's anchor is a context time, and a plan's origin (the context time
 * at which playback-clock time 0 sounds) is
 * `anchor.audioTime - ticksToSeconds(tempo, anchor.tick) / speed`, so
 * playback-clock time `t` sounds at `origin + t`, with the loop folded the way
 * `positionAt` folds it. The picture lives on the visual clock:
 *
 *     visualTime = visualAudioTime(audioTimeOfFrame, outputLatency, userOffset)
 *                = audioTimeOfFrame - outputLatency - userOffset / 1000
 *
 * and a frame shows `positionAt(state, visualTime)` (the host applies the
 * latency offset: ledger J25). `audioTimeOfFrame` is `currentTime` read in the
 * rAF callback moved back to the frame's timestamp:
 * `currentTime + (rAF timestamp - performance.now()) / 1000`. A note sounding
 * at context time c is heard when the context clock reads about c + latency;
 * the picture then shows the tick of c (offset 0), so sound and picture meet.
 * `getOutputTimestamp()` is used for the other side, the offset readout (what
 * is actually reaching the speakers), see {@link RuntimeSnapshot.offsetMs}.
 */

import { planWindow } from "@gt/audioplan";
import type {
  AudioEvent,
  AudioSources,
  CameraPolicy,
  ClockMode,
  CountInBars,
  FretEventId,
  FretboardFrame,
  LensTrack,
  LoopRange,
  Lookahead,
  MetronomeConfig,
  ResolvedLensTrack,
  SeekTarget,
  Timeline,
  TransportAction,
  TransportPosition,
  TransportState,
  Viewport,
} from "@gt/contracts";
import { frameAt, viewportFor } from "@gt/lens";
import { initialTransport, positionAt, ticksToSeconds, transport } from "@gt/timeline";
import {
  calibrateTaps,
  clampLatencyOffsetMs,
  deviceOutputLatency,
  userOffsetFromCalibration,
  visualAudioTime,
  type TapCalibration,
} from "../audio";
import { FLASH_SECONDS, createFpsMeter, offsetReadoutMs } from "./frameLoop";
import {
  START_LEAD_SECONDS,
  createScheduler,
  type Cut,
  type SchedulePlan,
  type Scheduler,
  type SchedulerSink,
} from "./scheduler";

/** Clocks the runtime reads. */
export interface RuntimeClock {
  /** `AudioContext.currentTime`, seconds. */
  now(): number;
  /** `performance.now()`, milliseconds (the time base of rAF timestamps). */
  perfNow(): number;
  /** The device's own output latency estimate, seconds (`deviceOutputLatency`). */
  outputLatency(): number;
  /** `AudioContext.getOutputTimestamp()` when the browser has it. */
  outputTimestamp?(): { contextTime?: number; performanceTime?: number } | undefined;
}

/** Everything the runtime touches outside itself, injectable for tests. */
export interface RuntimeDeps {
  clock: RuntimeClock;
  sink: SchedulerSink;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
  requestFrame(cb: (timestamp: number) => void): unknown;
  cancelFrame(handle: unknown): void;
  isHidden(): boolean;
  /** Subscribes to the page becoming visible or hidden; returns the unsubscribe function. */
  onVisibilityChange?(listener: () => void): () => void;
}

/** The piece the runtime plays. */
export interface RuntimePiece {
  timeline: Timeline;
  track: LensTrack;
  resolved: ResolvedLensTrack;
}

/** User settings the runtime owns (the loop, speed and mode also live in the transport state). */
export interface RuntimeSettings {
  /** 0.25 to 1. */
  speed: number;
  mode: ClockMode;
  countIn: CountInBars;
  lookahead: Lookahead;
  camera: CameraPolicy;
  /** -300 to 300 ms. */
  latencyOffsetMs: number;
  /** Click through playback (the count-in always clicks). */
  clicks: boolean;
}

/** What the runtime publishes every frame. */
export interface RuntimeSnapshot {
  /** `positionAt(transport, visualTime)`; negative tick during a count-in. */
  position: TransportPosition;
  /** `frameAt` at `max(0, position.tick)`. */
  frame: FretboardFrame;
  /** The camera under `settings.camera`, threaded through `viewportFor` (J30). */
  camera: Viewport;
  transport: TransportState;
  settings: RuntimeSettings;
  playing: boolean;
  /** Frames per second over the last second of rAF callbacks (0 until two frames). */
  fps: number;
  /**
   * The audio-to-visual offset readout in ms, signed (see `offsetReadoutMs`):
   * the context time the frame shows minus the context time being heard when
   * it is presented, `visualTime - heardTime`. `heardTime` is
   * `getOutputTimestamp().contextTime + (frame time - performanceTime) / 1000`,
   * else `audioTime - outputLatency`. With the timestamp's latency `L`, the
   * estimate `E` and the user offset `U` (all ms) it is `L - E - U`: 0 when the
   * estimate is exact and the offset is 0 (or exactly makes up the error).
   */
  offsetMs: number;
  /** True for 50 ms of visual time at each calibration click. */
  flash: boolean;
  calibrating: boolean;
  /** Context time of the frame, seconds. */
  audioTime: number;
  /** The context time the frame shows, seconds (`audioTime - latency - offset`). */
  visualTime: number;
}

/** A loop given as bars of the unrolled timeline (0-based, inclusive). */
export interface LoopBars {
  fromBar: number;
  toBar: number;
}

/** Options of {@link Runtime.startCalibration}. */
export interface CalibrationOptions {
  /** Click tempo, bpm (default 90). */
  bpm?: number;
}

/** What {@link Runtime.finishCalibration} returns. */
export interface CalibrationResult {
  /** `calibrateTaps` over the clicks that have sounded and the taps. */
  calibration: TapCalibration;
  /** `userOffsetFromCalibration` of it (clamped), or `undefined` when the calibration failed. */
  suggestedOffsetMs: number | undefined;
}

/**
 * The runtime. Actions apply at once and publish a snapshot synchronously;
 * the frame loop publishes every frame while playing (or calibrating), and
 * while paused only when something changed. While calibrating the transport
 * actions are ignored.
 */
export interface Runtime {
  getSnapshot(): RuntimeSnapshot;
  subscribe(listener: () => void): () => void;
  play(): void;
  pause(): void;
  seek(target: SeekTarget): void;
  /** Step mode: the next or previous group, its events played at nominal tempo. */
  step(direction: "forward" | "back"): void;
  setSpeed(speed: number): void;
  /** A loop over bars `fromBar` to `toBar` inclusive (0-based, unrolled), or none. */
  setLoop(loop: LoopBars | null): void;
  setMode(mode: ClockMode): void;
  setCountIn(countIn: CountInBars): void;
  setLookahead(lookahead: Lookahead): void;
  setCamera(policy: CameraPolicy): void;
  setLatencyOffsetMs(ms: number): void;
  setClicks(on: boolean): void;
  /** Stops playback and plays a steady click (no piece needed), recording its times. */
  startCalibration(options?: CalibrationOptions): void;
  /** Records a tap at `contextTime` (on the audio clock). */
  tap(contextTime: number): void;
  /** Records a tap from a DOM event timestamp (`event.timeStamp`, ms on the `performance.now()` clock). */
  tapAt(eventTimeStampMs: number): void;
  /** Ends calibration; returns the calibration and the suggested offset without changing the setting. */
  finishCalibration(): CalibrationResult;
  cancelCalibration(): void;
  /** Stops the timer, the animation frame loop and the sound; later calls do nothing. */
  dispose(): void;
}

/** Default click tempo of the calibration. */
const CALIBRATION_BPM = 90;
/** Anchor audio time of a step position that no action landed (the reducer's sentinel). */
const NO_MOTION_LIMIT = 1e300;
/** Window of a step group lookup: events of one group all start on its tick. */
const GROUP_WINDOW_SECONDS = 1e-6;

/** An empty one bar piece: calibration and tests need a runtime without a piece. */
function blankPiece(): RuntimePiece {
  const timeline: Timeline = {
    ppq: 960,
    trackId: "",
    tempo: { points: [{ tick: 0, bpm: 120, seconds: 0 }] },
    bars: [{ index: 0, sourceBar: 0, startTick: 0, endTick: 3840, timeSig: [4, 4] }],
    events: [],
    groups: [],
    chords: [],
    hands: [],
    instrument: { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 },
    endTick: 3840,
    confidence: { sequence: 1, timing: 1, articulation: 1 },
  };
  return { timeline, track: [], resolved: [] };
}

/**
 * The click for the timeline: with a timeline, audioplan follows its bar spans
 * and tempo map and ignores bpm and meter, so only the levels (accent, then
 * normal) and the count-in length matter here. A minimal metronome config
 * (audioplan's click planning is used as is; there is no generator import).
 */
function metronome(bpm: number, countInBars: number): MetronomeConfig {
  return {
    bpm,
    beatsPerBar: 4,
    beatUnit: "quarter",
    subdivision: 1,
    swing: 50,
    levels: ["accent", "normal", "normal", "normal"],
    countInBars,
  };
}

/**
 * Creates a runtime. With no piece it plays an empty one bar piece, which is
 * all calibration needs. `settings` are the initial settings (clamped).
 */
export function createRuntime(deps: RuntimeDeps, piece?: RuntimePiece, init: Partial<RuntimeSettings> = {}): Runtime {
  const { timeline, track, resolved } = piece ?? blankPiece();
  const { clock, sink } = deps;
  const tempo = timeline.tempo;

  let state: TransportState = initialTransport(timeline, {
    ...(init.mode === undefined ? {} : { mode: init.mode }),
    ...(init.countIn === undefined ? {} : { countIn: init.countIn }),
    ...(init.speed === undefined ? {} : { speed: init.speed }),
  });
  let lookahead: Lookahead = init.lookahead ?? "next";
  let camera: CameraPolicy = init.camera ?? "follow";
  let latencyOffsetMs = clampLatencyOffsetMs(init.latencyOffsetMs ?? 0);
  let clicks = init.clicks ?? false;

  let disposed = false;
  let dirty = true;
  let prevCamera: Viewport | undefined;
  let lastFps = 0;
  let frameHandle: unknown;
  let planKey: string | undefined;
  let stepKey: string | undefined;
  let calibration: { bpm: number; clicks: number[]; taps: number[] } | undefined;
  const listeners = new Set<() => void>();
  const fps = createFpsMeter();

  const strum = new Map<FretEventId, number>();
  for (const e of timeline.events) if (e.strum !== undefined) strum.set(e.id, e.strum.index);
  const strumIndexOf = (id: FretEventId): number | undefined => strum.get(id);

  const bar0Length = ((timeline.bars[1]?.startTick ?? timeline.endTick) - (timeline.bars[0]?.startTick ?? 0)) || 3840;

  // -------------------------------------------------------------------------
  // The scheduler and what it plays

  const scheduler: Scheduler = createScheduler({
    now: clock.now,
    setInterval: deps.setInterval,
    clearInterval: deps.clearInterval,
    isHidden: deps.isHidden,
    sink,
    onTick: () => onSchedulerTick(),
  });

  /** Bars of count-in still to play: from the anchor of a running count-in (the setting applies from the next start). */
  const countInBarsOf = (s: TransportState): number => (s.anchor.tick < 0 ? Math.ceil(-s.anchor.tick / bar0Length) : 0);

  /** The loop `positionAt` will actually fold: it only wraps while the anchor is before B. */
  const effectiveLoop = (s: TransportState): LoopRange | undefined =>
    s.loop !== undefined && s.anchor.tick < s.loop.b ? s.loop : undefined;

  function planKeyOf(s: TransportState): string {
    const loop = effectiveLoop(s);
    return [s.anchor.audioTime, s.anchor.tick, s.speed, loop === undefined ? "" : `${loop.a}-${loop.b}`, clicks, countInBarsOf(s)].join("|");
  }

  /** The metric plan of a playing state: where the playback clock sits in context time, and what to plan. */
  function planOf(s: TransportState): SchedulePlan {
    const from = ticksToSeconds(tempo, s.anchor.tick) / s.speed;
    const countIn = countInBarsOf(s);
    const sources: AudioSources = { timeline, speed: s.speed };
    const loop = effectiveLoop(s);
    if (loop !== undefined) sources.loop = loop;
    if (clicks || countIn > 0) sources.metronome = metronome(120, countIn);
    // With the click setting off only the count-in (negative playback time) clicks.
    const filter = clicks ? undefined : (e: AudioEvent): boolean => e.voice !== "click" || e.time < 0;
    return {
      sources,
      origin: s.anchor.audioTime - from,
      from,
      strumIndexOf,
      ...(filter === undefined ? {} : { filter }),
    };
  }

  /** Step mode: the group the anchor landed on, its guitar events at nominal tempo (speed 1), from the anchor's context time. */
  function playGroup(s: TransportState): void {
    const tick = s.anchor.tick;
    if (!timeline.groups.some((g) => g.tick === tick)) return;
    const nominal = ticksToSeconds(tempo, tick);
    const events = planWindow({ timeline, speed: 1 }, nominal, nominal + GROUP_WINDOW_SECONDS).filter((e) => e.voice === "guitar");
    if (events.length > 0) sink.schedule(events, s.anchor.audioTime - nominal, { strumIndexOf });
  }

  /**
   * Brings the sink in line with the state after an action: replans on every
   * change that breaks continuity (a new anchor, speed, loop or click
   * setting), stops when paused. `how` is what the action cuts: a seek or a
   * step silences everything, a pause or a rate change only what has not
   * started, the end of the piece nothing.
   */
  function reconcile(how: Cut): void {
    if (calibration !== undefined) return;
    const now = clock.now();
    if (state.mode === "step") {
      planKey = undefined;
      if (scheduler.running) scheduler.stop(how === "none" ? "unstarted" : how);
      const key = `${state.anchor.audioTime}|${state.anchor.tick}`;
      if (state.anchor.audioTime < NO_MOTION_LIMIT && key !== stepKey) {
        stepKey = key;
        sink.stopAll(now);
        playGroup(state);
      }
      return;
    }
    stepKey = undefined;
    if (!state.playing) {
      planKey = undefined;
      if (scheduler.running) scheduler.stop(how);
      else if (how === "all") sink.stopAll(now);
      return;
    }
    const key = planKeyOf(state);
    if (key === planKey && scheduler.running) return;
    const running = scheduler.running;
    planKey = key;
    scheduler.start(planOf(state), running ? (how === "none" ? "unstarted" : how) : how === "all" ? "all" : "none");
  }

  // -------------------------------------------------------------------------
  // Frames

  /** Maps a rAF timestamp to the audio clock and the visual clock (see the module notes). */
  function sample(ts: number): { audioTime: number; visualTime: number; offsetMs: number } {
    const audioTime = clock.now() + Math.min(0, (ts - clock.perfNow()) / 1000);
    const latency = clock.outputLatency();
    const visualTime = visualAudioTime(audioTime, latency, latencyOffsetMs);
    const stamp = clock.outputTimestamp?.();
    const stamped =
      stamp !== undefined &&
      stamp.contextTime !== undefined &&
      stamp.performanceTime !== undefined &&
      Number.isFinite(stamp.contextTime) &&
      Number.isFinite(stamp.performanceTime) &&
      stamp.performanceTime > 0;
    const heardTime = stamped ? (stamp.contextTime as number) + (ts - (stamp.performanceTime as number)) / 1000 : audioTime - latency;
    return { audioTime, visualTime, offsetMs: offsetReadoutMs(visualTime, heardTime) };
  }

  const flashAt = (visualTime: number): boolean =>
    calibration !== undefined && calibration.clicks.some((c) => visualTime >= c && visualTime < c + FLASH_SECONDS);

  let snapshot: RuntimeSnapshot = undefined as unknown as RuntimeSnapshot;

  function build(s: ReturnType<typeof sample>, position: TransportPosition): RuntimeSnapshot {
    const tick = Math.max(0, position.tick);
    const loop = state.loop;
    const frame = frameAt(timeline, track, resolved, tick, { lookahead, ...(loop === undefined ? {} : { loop }) });
    prevCamera = viewportFor(timeline, tick, camera, prevCamera);
    return {
      position,
      frame,
      camera: prevCamera,
      transport: state,
      settings: { speed: state.speed, mode: state.mode, countIn: state.countIn, lookahead, camera, latencyOffsetMs, clicks },
      playing: state.playing,
      fps: lastFps,
      offsetMs: s.offsetMs,
      flash: flashAt(s.visualTime),
      calibrating: calibration !== undefined,
      audioTime: s.audioTime,
      visualTime: s.visualTime,
    };
  }

  function publish(ts: number, position?: TransportPosition, s = sample(ts)): void {
    snapshot = build(s, position ?? positionAt(state, s.visualTime));
    dirty = false;
    for (const listener of [...listeners]) listener();
  }

  function onFrame(ts: number): void {
    if (disposed) return;
    frameHandle = deps.requestFrame(onFrame);
    lastFps = fps.frame(ts);
    const s = sample(ts);
    const position = positionAt(state, s.visualTime);
    const changed =
      dirty || state.playing || calibration !== undefined || position.tick !== snapshot.position.tick || snapshot.transport !== state;
    if (changed) publish(ts, position, s);
  }

  /** Every scheduler tick while playing: end-of-piece detection on the visual clock (the picture reaches the end last). */
  function onSchedulerTick(): void {
    if (disposed || !state.playing || state.mode !== "metric") return;
    const visual = visualAudioTime(clock.now(), clock.outputLatency(), latencyOffsetMs);
    const next = transport(state, { type: "tick", audioTime: visual });
    const ended = !next.playing;
    state = next;
    if (ended) {
      dirty = true;
      reconcile("none");
      publish(clock.perfNow());
    }
  }

  // -------------------------------------------------------------------------
  // Actions

  /** The time to re-anchor a running transport at: now, but never before a start that is still ahead. */
  const reanchorTime = (): number => {
    const now = clock.now();
    return state.playing ? Math.max(now, state.anchor.audioTime) : now;
  };

  function act(action: TransportAction, how: Cut, resetCamera = false): void {
    if (disposed || calibration !== undefined) return;
    state = transport(state, action);
    dirty = true;
    if (resetCamera) prevCamera = undefined;
    reconcile(how);
    publish(clock.perfNow());
  }

  function changed(): void {
    if (disposed) return;
    dirty = true;
    publish(clock.perfNow());
  }

  function stopCalibration(): void {
    if (calibration === undefined) return;
    calibration = undefined;
    scheduler.stop("unstarted");
    dirty = true;
    publish(clock.perfNow());
  }

  const loopOf = (loop: LoopBars): LoopRange | undefined => {
    const last = timeline.bars.length - 1;
    if (!Number.isFinite(loop.fromBar) || !Number.isFinite(loop.toBar) || last < 0) return undefined;
    const from = Math.min(last, Math.max(0, Math.floor(Math.min(loop.fromBar, loop.toBar))));
    const to = Math.min(last, Math.max(0, Math.floor(Math.max(loop.fromBar, loop.toBar))));
    const a = timeline.bars[from];
    const b = timeline.bars[to];
    return a === undefined || b === undefined ? undefined : { a: a.startTick, b: b.endTick };
  };

  const runtime: Runtime = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    play: () => act({ type: "play", audioTime: clock.now() + START_LEAD_SECONDS }, "none"),
    pause: () => act({ type: "pause", audioTime: reanchorTime() }, "unstarted"),
    seek: (target) => act({ type: "seek", target, audioTime: clock.now() + START_LEAD_SECONDS }, "all", true),
    step: (direction) => act({ type: "step", direction, audioTime: clock.now() + START_LEAD_SECONDS }, "all", true),
    setSpeed: (speed) => act({ type: "setSpeed", speed, audioTime: reanchorTime() }, "unstarted"),
    setLoop(loop) {
      const range = loop === null ? null : loopOf(loop);
      if (range === undefined) return;
      act({ type: "setLoop", loop: range, audioTime: reanchorTime() }, "unstarted");
    },
    setMode: (mode) => act({ type: "setMode", mode, audioTime: clock.now() }, "unstarted", true),
    setCountIn: (countIn) => act({ type: "setCountIn", countIn, audioTime: clock.now() }, "none"),
    setLookahead(next) {
      lookahead = next;
      changed();
    },
    setCamera(policy) {
      camera = policy;
      prevCamera = undefined;
      changed();
    },
    setLatencyOffsetMs(ms) {
      latencyOffsetMs = clampLatencyOffsetMs(ms);
      changed();
    },
    setClicks(on) {
      if (disposed || clicks === on) return;
      clicks = on;
      reconcile("unstarted");
      changed();
    },
    startCalibration(options = {}) {
      if (disposed) return;
      const bpm = Math.min(400, Math.max(20, options.bpm !== undefined && Number.isFinite(options.bpm) ? options.bpm : CALIBRATION_BPM));
      const now = clock.now();
      if (scheduler.running) scheduler.stop("none");
      calibration = undefined;
      state = transport(state, { type: "pause", audioTime: reanchorTime() });
      planKey = undefined;
      stepKey = undefined;
      sink.stopAll(now);
      const mine = { bpm, clicks: [] as number[], taps: [] as number[] };
      calibration = mine;
      scheduler.start(
        {
          sources: { speed: 1, metronome: metronome(bpm, 0) },
          origin: now + START_LEAD_SECONDS,
          from: 0,
          observe: (events, origin) => {
            for (const e of events) if (e.voice === "click") mine.clicks.push(origin + e.time);
          },
        },
        "none",
      );
      dirty = true;
      publish(clock.perfNow());
    },
    tap(contextTime) {
      if (calibration !== undefined && Number.isFinite(contextTime)) calibration.taps.push(contextTime);
    },
    tapAt() {
      throw new Error("not implemented: tapAt");
    },
    finishCalibration() {
      if (calibration === undefined) return { calibration: { ok: false, reason: "no-clicks" }, suggestedOffsetMs: undefined };
      const now = clock.now();
      const sounded = calibration.clicks.filter((c) => c <= now);
      const result = calibrateTaps(sounded, calibration.taps, 60 / calibration.bpm);
      const suggestedOffsetMs = result.ok ? userOffsetFromCalibration(result.offsetMs, clock.outputLatency()) : undefined;
      stopCalibration();
      return { calibration: result, suggestedOffsetMs };
    },
    cancelCalibration: stopCalibration,
    dispose() {
      if (disposed) return;
      disposed = true;
      scheduler.dispose();
      if (frameHandle !== undefined) deps.cancelFrame(frameHandle);
      frameHandle = undefined;
      sink.stopAll(clock.now());
      listeners.clear();
    },
  };

  publish(clock.perfNow());
  frameHandle = deps.requestFrame(onFrame);
  return runtime;
}

/** Dependencies for a live `AudioContext` in a browser page: its clock, timers, rAF and page visibility. */
export function browserRuntimeDeps(ctx: AudioContext, sink: SchedulerSink): RuntimeDeps {
  return {
    clock: {
      now: () => ctx.currentTime,
      perfNow: () => performance.now(),
      outputLatency: () => deviceOutputLatency(ctx),
      ...(typeof ctx.getOutputTimestamp === "function" ? { outputTimestamp: () => ctx.getOutputTimestamp() } : {}),
    },
    sink,
    setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
    clearInterval: (handle) => globalThis.clearInterval(handle as number),
    requestFrame: (cb) => requestAnimationFrame(cb),
    cancelFrame: (handle) => cancelAnimationFrame(handle as number),
    isHidden: () => document.visibilityState === "hidden",
  };
}
