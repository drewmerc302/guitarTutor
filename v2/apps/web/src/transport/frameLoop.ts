/**
 * Frame-loop helpers (02 sections 5.4 and 10, WP-42). Stub: the behaviour
 * lands with the implementation commit.
 */

/** Milliseconds of visual time a calibration flash stays on. */
export const FLASH_SECONDS = 0.05;

/** Frames per second over the last second of rAF timestamps (milliseconds). */
export interface FpsMeter {
  /** Records a frame at `timestampMs` and returns the figure. */
  frame(timestampMs: number): number;
  reset(): void;
}

/** Creates an fps meter. */
export function createFpsMeter(): FpsMeter {
  throw new Error("not implemented: createFpsMeter");
}

/**
 * Audio-to-visual offset readout in ms: what the frame shows minus what is
 * heard when it is presented. See the implementation for the formula.
 */
export function offsetReadoutMs(visualTime: number, heardTime: number): number {
  void visualTime;
  void heardTime;
  throw new Error("not implemented: offsetReadoutMs");
}
