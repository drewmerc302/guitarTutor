import type { Result, TapTempoFailure } from "@gt/contracts";

/** A tap closer than this to the previous one is a bounce and is ignored. */
const MIN_GAP_MS = 120;
/** A gap longer than this (or a stale last tap) starts a new run. */
const RESET_MS = 3000;
/** Only the most recent taps count toward the average. */
const MAX_TAPS = 8;

/**
 * Tempo in bpm from tap times in milliseconds, judged at time `now`
 * (milliseconds, same clock). The taps are sorted ascending first (a copy;
 * the input is not changed). Any non-finite tap time or `now` is a
 * "not-enough-taps" failure. Taps under 120 ms after the previous
 * accepted tap are ignored; a gap over 3 s, or `now` more than 3 s after the
 * last tap, discards everything before it. At least two taps in the current
 * run are needed; the result is the mean interval of the last 8 taps,
 * clamped to 20 to 400 bpm.
 */
export function tempoFromTaps(
  tapTimes: readonly number[],
  now: number,
): Result<number, TapTempoFailure> {
  if (!Number.isFinite(now) || !tapTimes.every((t) => Number.isFinite(t))) {
    return { ok: false, reason: "not-enough-taps" };
  }
  let run: number[] = [];
  for (const t of [...tapTimes].sort((a, b) => a - b)) {
    const prev = run[run.length - 1];
    if (prev === undefined) {
      run = [t];
      continue;
    }
    const gap = t - prev;
    if (gap < MIN_GAP_MS) continue;
    if (gap > RESET_MS) run = [t];
    else run.push(t);
  }
  const lastTap = run[run.length - 1];
  if (lastTap === undefined || now - lastTap > RESET_MS) {
    return { ok: false, reason: "not-enough-taps" };
  }
  const recent = run.slice(-MAX_TAPS);
  const first = recent[0];
  if (first === undefined || recent.length < 2) return { ok: false, reason: "not-enough-taps" };
  const meanMs = (lastTap - first) / (recent.length - 1);
  const bpm = 60000 / meanMs;
  return { ok: true, value: Math.min(400, Math.max(20, bpm)) };
}
