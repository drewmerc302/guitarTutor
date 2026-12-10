/**
 * Latency offset and tap calibration (WP-41 stub: the implementation lands in the next commit).
 */

export const LATENCY_OFFSET_MIN_MS = 0;
export const LATENCY_OFFSET_MAX_MS = 0;

/** Result of {@link calibrateTaps}. */
export type TapCalibration =
  | { ok: true; offsetMs: number; spreadMs: number; used: number; rejected: number }
  | { ok: false; reason: "no-clicks" | "no-taps" | "no-matching-taps" };

export function clampLatencyOffsetMs(ms: number): number {
  void ms;
  throw new Error("not implemented");
}

export function deviceOutputLatency(ctx: { baseLatency?: number; outputLatency?: number }): number {
  void ctx;
  throw new Error("not implemented");
}

export function calibrateTaps(
  clickTimes: readonly number[],
  tapTimes: readonly number[],
  beatSeconds?: number,
): TapCalibration {
  void clickTimes;
  void tapTimes;
  void beatSeconds;
  throw new Error("not implemented");
}

export function userOffsetFromCalibration(offsetMs: number, outputLatency: number): number {
  void offsetMs;
  void outputLatency;
  throw new Error("not implemented");
}

export function visualAudioTime(ctxCurrentTime: number, outputLatency: number, userOffsetMs: number): number {
  void ctxCurrentTime;
  void outputLatency;
  void userOffsetMs;
  throw new Error("not implemented");
}
