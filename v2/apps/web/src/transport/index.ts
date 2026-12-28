/**
 * The transport runtime (02 sections 5.4 and 7, WP-42): one transport bound
 * to the audio clock, a look-ahead scheduler feeding the audio sink, and a
 * frame loop that publishes position, frame and camera.
 */

export {
  HIDDEN_LOOKAHEAD_SECONDS,
  LOOKAHEAD_SECONDS,
  SCHEDULER_TICK_MS,
  START_LEAD_SECONDS,
  createScheduler,
} from "./scheduler";
export type { Cut, SchedulePlan, Scheduler, SchedulerDeps, SchedulerSink } from "./scheduler";
export { CLOCK_FORWARD_SLACK_SECONDS, CLOCK_REBASE_THRESHOLD_SECONDS, FLASH_SECONDS, createFpsMeter, offsetReadoutMs } from "./frameLoop";
export type { FpsMeter } from "./frameLoop";
export { browserRuntimeDeps, createRuntime } from "./runtime";
export type {
  CalibrationOptions,
  CalibrationResult,
  LoopBars,
  Runtime,
  RuntimeClock,
  RuntimeDeps,
  RuntimePiece,
  RuntimeOptions,
  RuntimeSettings,
  RuntimeSnapshot,
} from "./runtime";
export { useRuntimeSelector, useRuntimeSnapshot } from "./react";
