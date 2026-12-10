/**
 * Frame-loop helpers (02 sections 5.4 and 10, WP-42): the fps figure and the
 * audio-to-visual offset readout.
 */

/** Seconds of visual time a calibration flash stays on. */
export const FLASH_SECONDS = 0.05;

/**
 * How far the smoothed audio clock may drift from `AudioContext.currentTime`
 * before it is re-based on it, seconds. `currentTime` steps once per audio
 * callback (about 3 to 6 ms in Chromium), so the threshold sits above one step
 * and the clock is never re-based by the stepping alone.
 */
export const CLOCK_REBASE_THRESHOLD_SECONDS = 0.008;

/** Window the fps figure is taken over, milliseconds. */
const FPS_WINDOW_MS = 1000;

/** Frames per second over the last second of rAF timestamps. */
export interface FpsMeter {
  /** Records a frame at `timestampMs` and returns the figure (0 until two frames are in the window). */
  frame(timestampMs: number): number;
  reset(): void;
}

/**
 * An fps meter: keeps the rAF timestamps of the last second (always at least
 * the last two frames) and reads the figure as intervals per second, `(n - 1)
 * / (last - first)`, so a steady 60 Hz loop reads 60 whatever the window's
 * edge falls on.
 */
export function createFpsMeter(): FpsMeter {
  const times: number[] = [];
  return {
    frame(timestampMs) {
      if (!Number.isFinite(timestampMs)) return 0;
      times.push(timestampMs);
      while (times.length > 2 && timestampMs - (times[0] as number) > FPS_WINDOW_MS) times.shift();
      if (times.length < 2) return 0;
      const span = timestampMs - (times[0] as number);
      return span > 0 ? ((times.length - 1) * 1000) / span : 0;
    },
    reset() {
      times.length = 0;
    },
  };
}

/**
 * The audio-to-visual offset readout in ms, signed: what the frame shows
 * minus what is heard when it is presented, both as context time (the same
 * instant on the playback clock).
 *
 * - `visualTime`: the context time the frame shows, `visualAudioTime(context
 *   time of the frame, outputLatency, userOffset)`.
 * - `heardTime`: the context time of the sound reaching the speakers at that
 *   instant, from `AudioContext.getOutputTimestamp()` (`contextTime +
 *   (frame time - performanceTime)`), or, without it, the context time of the
 *   frame minus the latency estimate.
 *
 * Positive: the picture is ahead of the sound. With the timestamp's latency
 * `L` (frame context time minus heard time), the estimate `E` and the user
 * offset `U` it is `L - E - U` in ms: 0 when the estimate is exact and the
 * offset is 0, or when the offset makes up the estimate's error. It sees what
 * the browser knows; a delay the browser does not report (a Bluetooth link)
 * shows up only through the flash cue in calibration.
 */
export function offsetReadoutMs(visualTime: number, heardTime: number): number {
  return (visualTime - heardTime) * 1000;
}
