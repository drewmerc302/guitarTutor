/**
 * Audio-to-visual latency (02 sections 5.4 and 10): the user's offset
 * setting, the device's own output latency estimate, a pure tap-to-calibrate
 * helper and the visual clock the frame loop reads.
 *
 * Model: a sound scheduled at context time T is heard at T + device latency
 * + whatever the device does not report (a Bluetooth link, say). The visual
 * clock shows what is being heard now:
 * `visualAudioTime = currentTime - outputLatency - userOffset`.
 */

/** Smallest user latency offset, ms (02 section 5.4). */
export const LATENCY_OFFSET_MIN_MS = -300;
/** Largest user latency offset, ms (02 section 5.4). */
export const LATENCY_OFFSET_MAX_MS = 300;

/** Result of {@link calibrateTaps}. */
export type TapCalibration =
  | {
      ok: true;
      /** Median of tap time minus nearest click time, ms (positive: the taps come late). */
      offsetMs: number;
      /** Median absolute deviation of the accepted differences from the median, ms. */
      spreadMs: number;
      /** Taps used. */
      used: number;
      /** Taps more than half a beat from every click. */
      rejected: number;
    }
  | { ok: false; reason: "no-clicks" | "no-taps" | "no-matching-taps" };

/** The user's latency offset clamped to -300..300 ms; NaN is no offset (0). */
export function clampLatencyOffsetMs(ms: number): number {
  if (Number.isNaN(ms)) return 0;
  return Math.min(LATENCY_OFFSET_MAX_MS, Math.max(LATENCY_OFFSET_MIN_MS, ms));
}

const nonNegative = (x: number | undefined): number => (x !== undefined && Number.isFinite(x) && x > 0 ? x : 0);

/**
 * The device's own output latency estimate in seconds: `baseLatency +
 * outputLatency` of an AudioContext, each counted only where the browser
 * reports a finite, non-negative value (Safari lacks `outputLatency`; an
 * OfflineAudioContext has neither).
 */
export function deviceOutputLatency(ctx: { baseLatency?: number; outputLatency?: number }): number {
  return nonNegative(ctx.baseLatency) + nonNegative(ctx.outputLatency);
}

function median(sorted: readonly number[]): number {
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/**
 * Tap-to-calibrate. `clickTimes` are the context times the clicks were
 * scheduled at (the audio clock); `tapTimes` are the user's taps on the same
 * clock. Each tap is matched to its nearest click; a tap more than half a
 * beat from every click is rejected. `beatSeconds` defaults to the median gap
 * between the clicks (with a single click every tap is accepted). The result
 * is the median of tap minus click (robust to a few wild taps) and the median
 * absolute deviation as the spread. The offset includes the device's own
 * latency; {@link userOffsetFromCalibration} turns it into the setting.
 * Non-finite times are ignored. Pure.
 */
export function calibrateTaps(
  clickTimes: readonly number[],
  tapTimes: readonly number[],
  beatSeconds?: number,
): TapCalibration {
  const clicks = clickTimes.filter(Number.isFinite).sort((a, b) => a - b);
  if (clicks.length === 0) return { ok: false, reason: "no-clicks" };
  const taps = tapTimes.filter(Number.isFinite);
  if (taps.length === 0) return { ok: false, reason: "no-taps" };

  let beat = beatSeconds !== undefined && Number.isFinite(beatSeconds) && beatSeconds > 0 ? beatSeconds : Infinity;
  if (beat === Infinity && clicks.length >= 2) {
    const gaps = clicks.slice(1).map((c, i) => c - (clicks[i] as number)).sort((a, b) => a - b);
    const g = median(gaps);
    if (g > 0) beat = g;
  }

  const diffs: number[] = [];
  let rejected = 0;
  for (const tap of taps) {
    // Binary search for the first click at or after the tap; the nearest is it or the one before.
    let lo = 0;
    let hi = clicks.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((clicks[mid] as number) < tap) lo = mid + 1;
      else hi = mid;
    }
    let d = Infinity;
    if (lo < clicks.length) d = tap - (clicks[lo] as number);
    if (lo > 0) {
      const before = tap - (clicks[lo - 1] as number);
      if (Math.abs(before) < Math.abs(d)) d = before;
    }
    if (Math.abs(d) > beat / 2) rejected++;
    else diffs.push(d);
  }
  if (diffs.length === 0) return { ok: false, reason: "no-matching-taps" };

  diffs.sort((a, b) => a - b);
  const offset = median(diffs);
  const spread = median(diffs.map((d) => Math.abs(d - offset)).sort((a, b) => a - b));
  return { ok: true, offsetMs: offset * 1000, spreadMs: spread * 1000, used: diffs.length, rejected };
}

/**
 * The user offset setting from a calibration: the measured lag minus what
 * the device already reports (seconds), clamped to -300..300 ms.
 */
export function userOffsetFromCalibration(offsetMs: number, outputLatency: number): number {
  return clampLatencyOffsetMs(offsetMs - nonNegative(outputLatency) * 1000);
}

/**
 * The time the visual clock shows, in context seconds: the context's current
 * time minus the device's output latency (seconds) minus the user's offset
 * (ms, clamped to -300..300). A positive offset delays the picture to match a
 * slow output.
 */
export function visualAudioTime(ctxCurrentTime: number, outputLatency: number, userOffsetMs: number): number {
  return ctxCurrentTime - nonNegative(outputLatency) - clampLatencyOffsetMs(userOffsetMs) / 1000;
}
