/**
 * The transport runtime (02 sections 5.4 and 7, WP-42). Stub: the behaviour
 * lands with the implementation commit.
 */

import type {
  CameraPolicy,
  ClockMode,
  CountInBars,
  FretboardFrame,
  LensTrack,
  Lookahead,
  ResolvedLensTrack,
  SeekTarget,
  Timeline,
  TransportPosition,
  TransportState,
  Viewport,
} from "@gt/contracts";
import type { TapCalibration } from "../audio";
import type { SchedulerSink } from "./scheduler";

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
  position: TransportPosition;
  frame: FretboardFrame;
  camera: Viewport;
  transport: TransportState;
  settings: RuntimeSettings;
  playing: boolean;
  fps: number;
  offsetMs: number;
  flash: boolean;
  calibrating: boolean;
  audioTime: number;
  visualTime: number;
}

/** A loop given as bars of the unrolled timeline (0-based, inclusive). */
export interface LoopBars {
  fromBar: number;
  toBar: number;
}

/** Options of {@link Runtime.startCalibration}. */
export interface CalibrationOptions {
  bpm?: number;
}

/** What {@link Runtime.finishCalibration} returns. */
export interface CalibrationResult {
  calibration: TapCalibration;
  suggestedOffsetMs: number | undefined;
}

/** The runtime. */
export interface Runtime {
  getSnapshot(): RuntimeSnapshot;
  subscribe(listener: () => void): () => void;
  play(): void;
  pause(): void;
  seek(target: SeekTarget): void;
  step(direction: "forward" | "back"): void;
  setSpeed(speed: number): void;
  setLoop(loop: LoopBars | null): void;
  setMode(mode: ClockMode): void;
  setCountIn(countIn: CountInBars): void;
  setLookahead(lookahead: Lookahead): void;
  setCamera(policy: CameraPolicy): void;
  setLatencyOffsetMs(ms: number): void;
  setClicks(on: boolean): void;
  startCalibration(options?: CalibrationOptions): void;
  tap(contextTime: number): void;
  finishCalibration(): CalibrationResult;
  cancelCalibration(): void;
  dispose(): void;
}

/** Creates a runtime. With no piece it plays an empty one bar piece (calibration needs no timeline). */
export function createRuntime(
  deps: RuntimeDeps,
  piece?: RuntimePiece,
  settings?: Partial<RuntimeSettings>,
): Runtime {
  void deps;
  void piece;
  void settings;
  throw new Error("not implemented: createRuntime");
}

/** Dependencies for a live `AudioContext` in a browser page. */
export function browserRuntimeDeps(ctx: AudioContext, sink: SchedulerSink): RuntimeDeps {
  void ctx;
  void sink;
  throw new Error("not implemented: browserRuntimeDeps");
}
