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
 * latency offset: ledger J25). `audioTimeOfFrame` is the smoothed audio clock
 * at the frame's timestamp. `currentTime` steps once per audio callback (3 to
 * 6 ms), which would make the per-frame advance uneven, so it is extrapolated
 * from a base `(contextTime, performance.now())`:
 * `base.contextTime + (rAF timestamp - base.performanceTime) / 1000`, and the
 * base is replaced by the current reading when the extrapolation runs ahead of
 * `currentTime` by more than {@link CLOCK_REBASE_THRESHOLD_SECONDS} or falls
 * behind it by more than {@link CLOCK_FORWARD_SLACK_SECONDS} (the first reading
 * is stale by up to one step; the base creeps up to the latest). A note
 * sounding at context time c is heard when the context clock reads about c +
 * latency; the picture then shows the tick of c (offset 0), so sound and
 * picture meet. `getOutputTimestamp()` is used for the other side, the offset
 * readout (what is actually reaching the speakers), see
 * {@link RuntimeSnapshot.offsetMs}; the visual clock does not read it, or the
 * readout would always be minus the user offset.
 *
 * No jump in position (02 section 11). The audio side re-anchors at the
 * context clock the moment pause, setSpeed or setLoop is called (the sound
 * changes then), but the picture is `latency + offset` behind that clock. The
 * runtime therefore keeps the previous transport state with the audio time at
 * which the new one takes over, and publishes `positionAt(previous,
 * visualTime)` until the visual clock reaches that time: the position is
 * continuous across the change. Play, seek and step show their result at once.
 *
 * Count-in. At tick 0 it is the reducer's: a prelude at negative ticks. From any
 * other place the runtime makes it: the start is anchored the count-in's length
 * ahead, which `positionAt` shows as standing still at the starting tick, and the
 * clicks (the starting bar's meter and tempo, at the speed set) are handed over
 * with the plan. A loop's later passes do not count in, and a change of speed or
 * loop meanwhile keeps the clicks still to come and the moment of the start.
 *
 * With {@link RuntimeOptions.countInEachPass} a loop over the whole piece counts in
 * before every pass. Such a pass is planned without its loop, up to its end; once
 * all of it has been handed over, the next one is anchored at that end, at the
 * negative ticks of its count-in, and the picture stays with the old one until
 * it gets there. So the count-in starts on the bar line, with no gap before it.
 */

import { planWindow } from "@gt/audioplan";
import type {
  AudioEvent,
  AudioSources,
  BackingPlan,
  CameraPolicy,
  ClockMode,
  CountInBars,
  EventStrum,
  FretEventId,
  FretboardFrame,
  LensTrack,
  LoopRange,
  Lookahead,
  MetronomeConfig,
  ResolvedLensTrack,
  SeekTarget,
  SongBand,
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
  type Mix,
  type TapCalibration,
} from "../audio";
import {
  CLOCK_FORWARD_SLACK_SECONDS,
  CLOCK_REBASE_THRESHOLD_SECONDS,
  FLASH_SECONDS,
  createFpsMeter,
  offsetReadoutMs,
} from "./frameLoop";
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
  /** What plays along with it, and how loud each part is. */
  band?: { readonly backing: BackingPlan; readonly mix: Mix };
  /** The other tracks of the song, which play along with it; a step in step mode sounds without them. */
  others?: SongBand;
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

/** How the runtime starts: its settings, and what stays as it is for all of its life. */
export interface RuntimeOptions extends RuntimeSettings {
  /** A loop over the whole piece counts in before every pass, not only the first, while a count-in is set. */
  countInEachPass: boolean;
  /** The clock runs and the picture goes by, but none of the notes sounds: for a piece whose timing is a guess. The count-in clicks, and a step in step mode sounds. */
  silent: boolean;
}

/**
 * What the runtime publishes every frame.
 *
 * `position` and `frame` (and `camera`) are the picture: they follow the visual
 * clock, which is `latency + offset` behind the audio clock, so after pause,
 * setSpeed or setLoop they may still show the replaced state for up to that
 * long (the position stays continuous). `transport` is the sound: the new
 * state at once, as soon as the action is applied. During that window
 * `transport` therefore leads `position` and `frame`.
 */
export interface RuntimeSnapshot {
  /** The picture: `positionAt(shown state, visualTime)`; negative tick during a count-in. */
  position: TransportPosition;
  /** The picture: `frameAt` at `max(0, position.tick)`. */
  frame: FretboardFrame;
  /** The camera under `settings.camera`, threaded through `viewportFor` (J30). */
  camera: Viewport;
  /** The sound: the transport state the audio follows, the new state at once after an action (the picture may still show the replaced one). */
  transport: TransportState;
  settings: RuntimeSettings;
  playing: boolean;
  /** True while the picture is in a count-in, to tick 0 or to any other place. */
  countingIn: boolean;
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
 *
 * The animation frame loop starts on the first `subscribe` or the first
 * action, not when the runtime is created, and keeps running until
 * {@link Runtime.dispose}: the caller must dispose a runtime it is done with
 * (a UI does so when its owner unmounts), or the loop leaks. A listener that
 * throws is reported with `console.error` and does not stop the others.
 */
export interface Runtime {
  getSnapshot(): RuntimeSnapshot;
  subscribe(listener: () => void): () => void;
  /** Plays, after the count-in when one is set. `countIn: false` goes on without one from any place but tick 0. */
  play(options?: { countIn?: boolean }): void;
  pause(): void;
  seek(target: SeekTarget): void;
  /** Step mode: the next or previous group, its events played at nominal tempo. */
  step(direction: "forward" | "back"): void;
  /**
   * Changes the speed; the position does not jump. The sound changes at once:
   * what has not started is canceled and replanned at the new rate, which also
   * cancels the strum-delayed tail of a chord that is in progress (the strings
   * of the chord not yet struck are not played). The picture follows when the
   * visual clock reaches the change.
   */
  setSpeed(speed: number): void;
  /**
   * A loop over bars `fromBar` to `toBar` inclusive (0-based, unrolled), or
   * none. Like {@link Runtime.setSpeed} it cancels everything not yet started
   * and replans, including the strum-delayed tail of a chord in progress.
   *
   * A range `{ a, b }` is in ticks, B exclusive, and its ends may lie inside a
   * bar: each moves outward to the nearest note or bar line. A reversed range is
   * turned round and one that runs past the piece is cut to it; one that is
   * empty, wholly outside the piece or not finite is ignored.
   */
  setLoop(loop: LoopBars | LoopRange | null): void;
  /**
   * Shows another lens track over the same piece. Only the picture changes: the
   * clock, the scheduled sound, the position and the loop are untouched. Ignored
   * when `resolved` does not have one entry per segment of `track`.
   */
  setLens(track: LensTrack, resolved: ResolvedLensTrack): void;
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
  /**
   * Records a tap from a DOM event timestamp (`event.timeStamp`, ms on the
   * `performance.now()` clock), converted to context time with the same
   * mapping the frame loop uses for its own timestamps.
   */
  tapAt(eventTimeStampMs: number): void;
  /** Ends calibration; returns the calibration and the suggested offset without changing the setting. */
  finishCalibration(): CalibrationResult;
  cancelCalibration(): void;
  /**
   * Stops the timer, the animation frame loop, the visibility subscription and
   * the sound; later calls do nothing. The caller must call it.
   */
  dispose(): void;
}

/** Default click tempo of the calibration. */
const CALIBRATION_BPM = 90;
/** Anchor audio time of a step position that no action landed (the reducer's sentinel). */
const NO_MOTION_LIMIT = 1e300;
/** Window of a step group lookup: events of one group all start on its tick. */
const GROUP_WINDOW_SECONDS = 1e-6;
/** Rounding allowance when asking whether the plan has reached the audio end of the piece. */
const END_COVERAGE_EPSILON_SECONDS = 1e-9;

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
export function createRuntime(deps: RuntimeDeps, piece?: RuntimePiece, init: Partial<RuntimeOptions> = {}): Runtime {
  const loaded = piece ?? blankPiece();
  const { timeline, band, others } = loaded;
  let { track, resolved } = loaded;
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
  const countInEachPass = init.countInEachPass ?? false;
  const silent = init.silent ?? false;

  let disposed = false;
  let dirty = true;
  let prevCamera: Viewport | undefined;
  let lastFps = 0;
  let frameHandle: unknown;
  let planKey: string | undefined;
  let stepKey: string | undefined;
  /** The clicks of a count-in to a place other than tick 0: times in context seconds, all before `until`, where the music starts. */
  let countIn: { clicks: readonly AudioEvent[]; until: number } | undefined;
  let calibration: { bpm: number; clicks: number[]; taps: number[] } | undefined;
  /** Base of the smoothed audio clock: a context time and the `performance.now()` it was read at. */
  let clockBase: { contextTime: number; performanceTime: number } | undefined;
  /** The audio time last sampled for a frame: the sampled time never goes below it (see {@link sample}). */
  let lastAudioTime = Number.NEGATIVE_INFINITY;
  /**
   * States the picture still shows: each was replaced by the next one (or by the
   * current state) at audio time `until`, and is shown until the visual clock
   * reaches it. Ascending in `until`.
   */
  const held: { state: TransportState; until: number }[] = [];
  const listeners = new Set<() => void>();
  const fps = createFpsMeter();

  const strum = new Map<FretEventId, EventStrum>();
  for (const e of timeline.events) if (e.strum !== undefined) strum.set(e.id, e.strum);
  const strumOf = (id: FretEventId): EventStrum | undefined => strum.get(id);

  const bar0Length = ((timeline.bars[1]?.startTick ?? timeline.endTick) - (timeline.bars[0]?.startTick ?? 0)) || 3840;

  // -------------------------------------------------------------------------
  // The scheduler and what it plays

  const scheduler: Scheduler = createScheduler({
    now: clock.now,
    setInterval: deps.setInterval,
    clearInterval: deps.clearInterval,
    isHidden: deps.isHidden,
    ...(deps.onVisibilityChange === undefined ? {} : { onVisibilityChange: deps.onVisibilityChange }),
    sink,
    onTick: () => onSchedulerTick(),
  });

  /** Bars of count-in still to play: from the anchor of a running count-in (the setting applies from the next start). */
  const countInBarsOf = (s: TransportState): number => (s.anchor.tick < 0 ? Math.ceil(-s.anchor.tick / bar0Length) : 0);

  /** Whether every pass of the loop is a start of its own, with its count-in. Its anchor is then always in the pass that sounds. */
  const passesCounted = (s: TransportState): boolean => countInEachPass && s.countIn > 0 && s.mode === "metric" && s.loop?.a === 0 && s.loop.b === timeline.endTick;

  /** The loop to plan, which `positionAt` will fold as well: it only wraps while the anchor is before B, and a pass that is counted in ends at B. */
  const effectiveLoop = (s: TransportState): LoopRange | undefined =>
    s.loop !== undefined && s.anchor.tick < s.loop.b && !passesCounted(s) ? s.loop : undefined;

  function planKeyOf(s: TransportState): string {
    const loop = effectiveLoop(s);
    return [s.anchor.audioTime, s.anchor.tick, s.speed, loop === undefined ? "" : `${loop.a}-${loop.b}`, clicks, countInBarsOf(s)].join("|");
  }

  /** The metric plan of a playing state: where the playback clock sits in context time, and what to plan. */
  function planOf(s: TransportState): SchedulePlan {
    const from = ticksToSeconds(tempo, s.anchor.tick) / s.speed;
    const bars = countInBarsOf(s);
    const origin = s.anchor.audioTime - from;
    const sources: AudioSources = { timeline, speed: s.speed, ...(band === undefined ? {} : { backing: band.backing }), ...(others === undefined ? {} : { band: others }) };
    const loop = effectiveLoop(s);
    if (loop !== undefined) sources.loop = loop;
    if (clicks || bars > 0) sources.metronome = metronome(120, bars);
    // With the click setting off only the count-in (negative playback time) clicks.
    const filter = silent
      ? (e: AudioEvent): boolean => e.voice === "click" && e.time < 0
      : clicks
        ? undefined
        : (e: AudioEvent): boolean => e.voice !== "click" || e.time < 0;
    return {
      sources,
      origin,
      from,
      strumOf,
      ...(band === undefined ? {} : { mix: band.mix }),
      ...(others === undefined ? {} : { balance: true }),
      ...(countIn === undefined ? {} : { before: countIn.clicks.map((e) => ({ ...e, time: e.time - origin })) }),
      ...(filter === undefined ? {} : { filter }),
    };
  }

  /** The clicks of the count-in set, before a start at `tick`: that bar's meter at the tempo there. Their times count up to 0, where the music starts. */
  function countInTo(tick: number): { clicks: AudioEvent[]; seconds: number } {
    const bar = timeline.bars.filter((b) => b.startTick <= tick).at(-1);
    if (bar === undefined) return { clicks: [], seconds: 0 };
    const bpm = (tempo.points.filter((p) => p.tick <= tick).at(-1) ?? tempo.points[0])?.bpm ?? 120;
    const only = { ...bar, index: 0, startTick: 0, endTick: bar.endTick - bar.startTick };
    const alone: Timeline = { ...timeline, tempo: { points: [{ tick: 0, bpm, seconds: 0 }] }, bars: [only], events: [], groups: [], chords: [], hands: [], endTick: only.endTick };
    const seconds = (state.countIn * ticksToSeconds(alone.tempo, only.endTick)) / state.speed;
    return { clicks: planWindow({ timeline: alone, speed: state.speed, metronome: metronome(bpm, state.countIn) }, -seconds - 1, 0), seconds };
  }

  /** Step mode: the group the anchor landed on, its guitar events at nominal tempo (speed 1), from the anchor's context time. */
  function playGroup(s: TransportState): void {
    const tick = s.anchor.tick;
    if (!timeline.groups.some((g) => g.tick === tick)) return;
    const nominal = ticksToSeconds(tempo, tick);
    const events = planWindow({ timeline, speed: 1 }, nominal, nominal + GROUP_WINDOW_SECONDS).filter((e) => e.voice === "guitar");
    if (events.length > 0) sink.schedule(events, s.anchor.audioTime - nominal, { strumOf });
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
    const plan = planOf(state);
    // What has sounded stays as it was: planned again from its start, a hit of a moment ago would be heard twice.
    if (running && how !== "all") plan.from = Math.max(plan.from, now - plan.origin);
    scheduler.start(plan, running ? (how === "none" ? "unstarted" : how) : how === "all" ? "all" : "none");
  }

  // -------------------------------------------------------------------------
  // Frames

  /**
   * The smoothed audio clock at `performance.now()` time `ts`, in context
   * seconds: the base extrapolated to `ts`. The base is replaced by the current
   * `(currentTime, performance.now())` reading when there is none yet, when the
   * extrapolation has run ahead of `currentTime` by more than
   * {@link CLOCK_REBASE_THRESHOLD_SECONDS} (the clock stalled or hopped back), or
   * when `currentTime` has gone ahead of it by more than
   * {@link CLOCK_FORWARD_SLACK_SECONDS} (the base was stale, or the clock runs fast).
   */
  function contextTimeAt(ts: number): number {
    const contextTime = clock.now();
    const performanceTime = clock.perfNow();
    const ahead = clockBase === undefined ? 0 : clockBase.contextTime + (performanceTime - clockBase.performanceTime) / 1000 - contextTime;
    if (clockBase === undefined || ahead > CLOCK_REBASE_THRESHOLD_SECONDS || ahead < -CLOCK_FORWARD_SLACK_SECONDS) {
      clockBase = { contextTime, performanceTime };
    }
    return clockBase.contextTime + (ts - clockBase.performanceTime) / 1000;
  }

  /** Maps a rAF timestamp to the audio clock and the visual clock (see the module notes). */
  function sample(ts: number): { audioTime: number; visualTime: number; offsetMs: number } {
    // A frame timestamp is never ahead of the clock: read at most up to now.
    // Never backward while the context runs: a re-base of the smoothed clock, or a frame timestamp earlier than an
    // action's sample, would otherwise move the picture back by up to the step of `currentTime`.
    const audioTime = Math.max(lastAudioTime, contextTimeAt(Math.min(ts, clock.perfNow())));
    lastAudioTime = audioTime;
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

  /**
   * True while `visualTime` is inside the flash of a calibration click. The
   * clicks are in time order, so only the recent ones are looked at: the scan
   * goes back from the newest click to the first one that has started.
   */
  const flashAt = (visualTime: number): boolean => {
    if (calibration === undefined) return false;
    const times = calibration.clicks;
    for (let i = times.length - 1; i >= 0; i--) {
      const c = times[i] as number;
      if (c <= visualTime) return visualTime < c + FLASH_SECONDS;
    }
    return false;
  };

  let snapshot: RuntimeSnapshot = undefined as unknown as RuntimeSnapshot;

  /**
   * The state the picture shows at `visualTime`: the current one, or, right
   * after pause, setSpeed or setLoop, the one it replaced until the visual clock
   * reaches the change (the position stays continuous). Drops the held states the
   * visual clock has passed.
   */
  function shownAt(visualTime: number): TransportState {
    while (held.length > 0 && (held[0] as { until: number }).until <= visualTime) held.shift();
    return held[0]?.state ?? state;
  }

  function build(s: ReturnType<typeof sample>, shown: TransportState, position: TransportPosition): RuntimeSnapshot {
    const tick = Math.max(0, position.tick);
    const loop = shown.loop;
    const frame = frameAt(timeline, track, resolved, tick, { lookahead, ...(loop === undefined ? {} : { loop }) });
    prevCamera = viewportFor(timeline, tick, camera, prevCamera);
    return {
      position,
      frame,
      camera: prevCamera,
      transport: state,
      settings: { speed: state.speed, mode: state.mode, countIn: state.countIn, lookahead, camera, latencyOffsetMs, clicks },
      playing: state.playing,
      countingIn: position.inCountIn || (countIn !== undefined && s.visualTime < countIn.until),
      fps: lastFps,
      offsetMs: s.offsetMs,
      flash: flashAt(s.visualTime),
      calibrating: calibration !== undefined,
      audioTime: s.audioTime,
      visualTime: s.visualTime,
    };
  }

  /** Publishes a snapshot and tells the listeners; a listener that throws is reported and the others still run. */
  function publish(s: ReturnType<typeof sample>, shown: TransportState, position: TransportPosition): void {
    snapshot = build(s, shown, position);
    dirty = false;
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        console.error("transport runtime: a listener threw", error);
      }
    }
  }

  /** Samples the clocks at `performance.now()` and publishes. */
  function publishNow(): void {
    const s = sample(clock.perfNow());
    const shown = shownAt(s.visualTime);
    publish(s, shown, positionAt(shown, s.visualTime));
  }

  function onFrame(ts: number): void {
    if (disposed) return;
    frameHandle = deps.requestFrame(onFrame);
    lastFps = fps.frame(ts);
    const s = sample(ts);
    const shown = shownAt(s.visualTime);
    const position = positionAt(shown, s.visualTime);
    const changed =
      dirty ||
      state.playing ||
      calibration !== undefined ||
      held.length > 0 ||
      position.tick !== snapshot.position.tick ||
      snapshot.transport !== state;
    if (changed) publish(s, shown, position);
  }

  /** Starts the animation frame loop if it is not running (it starts on the first subscribe or action). */
  function ensureLoop(): void {
    if (disposed || frameHandle !== undefined) return;
    frameHandle = deps.requestFrame(onFrame);
  }

  /** The context time the piece's audio ends at under the state's anchor and speed (playback-clock end through the plan's origin). */
  const audioEndOf = (s: TransportState): number =>
    s.anchor.audioTime + (ticksToSeconds(tempo, timeline.endTick) - ticksToSeconds(tempo, s.anchor.tick)) / s.speed;

  /**
   * Every scheduler tick while playing: end-of-piece detection on the visual
   * clock (the picture reaches the end last). With a negative latency offset
   * the visual clock leads the audio, so the picture can reach the end while the
   * plan still has the last notes to hand over: the piece is not over, and the
   * scheduler keeps running, until the plan covers the audio end as well.
   */
  function onSchedulerTick(): void {
    if (disposed || !state.playing || state.mode !== "metric") return;
    if (passesCounted(state)) return countNextPass();
    const visual = visualAudioTime(clock.now(), clock.outputLatency(), latencyOffsetMs);
    const next = transport(state, { type: "tick", audioTime: visual });
    const ended = !next.playing;
    if (ended && scheduler.scheduledUntil() < audioEndOf(state) - END_COVERAGE_EPSILON_SECONDS) return;
    state = next;
    if (ended) {
      dirty = true;
      reconcile("none");
      publishNow();
    }
  }

  /** Once all of a counted pass has been handed over, the next one starts at its end, with its count-in. Nothing that was handed over is cut. */
  function countNextPass(): void {
    const end = audioEndOf(state);
    if (scheduler.scheduledUntil() < end - END_COVERAGE_EPSILON_SECONDS) return;
    held.push({ state, until: end });
    const over = transport(transport(state, { type: "pause", audioTime: end }), { type: "seek", target: { kind: "tick", tick: 0 }, audioTime: end });
    state = transport(over, { type: "play", audioTime: end });
    planKey = planKeyOf(state);
    scheduler.start(planOf(state), "none");
    dirty = true;
  }

  // -------------------------------------------------------------------------
  // Actions

  /** The time to re-anchor a running transport at: now, but never before a start that is still ahead. */
  const reanchorTime = (): number => {
    const now = clock.now();
    return state.playing ? Math.max(now, state.anchor.audioTime) : now;
  };

  /**
   * Keeps what the picture shows continuous (see the module notes): a running
   * metric state that pause, setSpeed or setLoop replaces stays on screen until
   * the visual clock reaches the new anchor; seek, step and a mode change move
   * the picture at once and drop what was held.
   */
  function hold(before: TransportState, action: TransportAction): void {
    if (action.type === "pause" || action.type === "setSpeed" || action.type === "setLoop") {
      if (before.playing && before.mode === "metric" && state !== before) held.push({ state: before, until: state.anchor.audioTime });
    } else if (action.type === "seek" || action.type === "step" || action.type === "setMode") {
      held.length = 0;
    }
  }

  function act(action: TransportAction, how: Cut, resetCamera = false): void {
    if (disposed || calibration !== undefined) return;
    ensureLoop();
    const before = state;
    state = transport(state, action);
    // It lasts as long as the start it leads to: a change of speed or loop keeps that, anything else moves it.
    if (countIn !== undefined && !(state.playing && state.anchor.audioTime === countIn.until)) countIn = undefined;
    hold(before, action);
    dirty = true;
    if (resetCamera) prevCamera = undefined;
    reconcile(how);
    publishNow();
  }

  function play(counted: boolean): void {
    if (disposed || calibration !== undefined || state.playing) return;
    const at = clock.now() + START_LEAD_SECONDS;
    const { playing, anchor } = transport(state, { type: "play", audioTime: at });
    if (!counted || !playing || state.countIn === 0 || anchor.tick <= 0) return act({ type: "play", audioTime: at }, "none");
    const lead = countInTo(anchor.tick);
    const until = at + lead.seconds;
    countIn = { clicks: lead.clicks.map((e) => ({ ...e, time: until + e.time })), until };
    act({ type: "play", audioTime: until }, "none");
  }

  function changed(): void {
    if (disposed) return;
    ensureLoop();
    dirty = true;
    publishNow();
  }

  function stopCalibration(): void {
    if (calibration === undefined) return;
    calibration = undefined;
    scheduler.stop("unstarted");
    dirty = true;
    publishNow();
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

  /** A tick range cut to the piece, or `undefined` when nothing of it is left; the reducer moves the ends to notes and bar lines. */
  const ticksOf = (loop: LoopRange): LoopRange | undefined => {
    if (!Number.isFinite(loop.a) || !Number.isFinite(loop.b)) return undefined;
    const a = Math.max(0, Math.min(loop.a, loop.b));
    const b = Math.min(timeline.endTick, Math.max(loop.a, loop.b));
    return a < b ? { a, b } : undefined;
  };

  const runtime: Runtime = {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      ensureLoop();
      return () => {
        listeners.delete(listener);
      };
    },
    play: (options) => play(options?.countIn !== false),
    pause: () => act({ type: "pause", audioTime: reanchorTime() }, "unstarted"),
    seek: (target) => act({ type: "seek", target, audioTime: clock.now() + START_LEAD_SECONDS }, "all", true),
    step: (direction) => act({ type: "step", direction, audioTime: clock.now() + START_LEAD_SECONDS }, "all", true),
    setSpeed: (speed) => act({ type: "setSpeed", speed, audioTime: reanchorTime() }, "unstarted"),
    setLoop(loop) {
      const range = loop === null ? null : "a" in loop ? ticksOf(loop) : loopOf(loop);
      if (range === undefined) return;
      act({ type: "setLoop", loop: range, audioTime: reanchorTime() }, "unstarted");
    },
    setLens(nextTrack, nextResolved) {
      if (disposed || nextTrack.length !== nextResolved.length) return;
      track = nextTrack;
      resolved = nextResolved;
      changed();
    },
    setMode: (mode) => act({ type: "setMode", mode, audioTime: clock.now() }, "unstarted", true),
    setCountIn(countIn) {
      // Whether the later passes count in may change with it: what is planned goes on from here, in the pass that sounds.
      if (countInEachPass && state.playing && countIn > 0 !== state.countIn > 0) act({ type: "setSpeed", speed: state.speed, audioTime: reanchorTime() }, "unstarted");
      act({ type: "setCountIn", countIn, audioTime: clock.now() }, "none");
    },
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
      ensureLoop();
      const bpm = Math.min(400, Math.max(20, options.bpm !== undefined && Number.isFinite(options.bpm) ? options.bpm : CALIBRATION_BPM));
      const now = clock.now();
      if (scheduler.running) scheduler.stop("none");
      calibration = undefined;
      state = transport(state, { type: "pause", audioTime: reanchorTime() });
      countIn = undefined;
      held.length = 0;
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
      publishNow();
    },
    tap(contextTime) {
      if (calibration !== undefined && Number.isFinite(contextTime)) calibration.taps.push(contextTime);
    },
    tapAt(eventTimeStampMs) {
      if (calibration !== undefined && Number.isFinite(eventTimeStampMs)) calibration.taps.push(contextTimeAt(eventTimeStampMs));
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

  // The first snapshot; the frame loop starts on the first subscribe or action.
  publishNow();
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
    onVisibilityChange: (listener) => {
      document.addEventListener("visibilitychange", listener);
      return () => document.removeEventListener("visibilitychange", listener);
    },
  };
}
