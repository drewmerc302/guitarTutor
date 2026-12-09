import type { AudioEvent, LoopRange, Seconds, TempoMap } from "@gt/contracts";
import { clipAutomation } from "./automation.js";
import { playSeconds } from "./time.js";

/**
 * A loop on the playback clock: the player runs from `a` to `b`, then jumps
 * back to `a`. Playback time keeps counting, so pass `k` (1, 2, ...) plays the
 * source from `a` to `b` shifted by `k * (b - a)`; pass 0 is everything
 * before `b`, including any lead-in before `a`.
 */
export interface LoopSpan {
  a: Seconds;
  b: Seconds;
}

/**
 * The loop in playback seconds, or `undefined` when there is no usable loop:
 * none given, no tempo to convert its ticks with, or a range that is empty,
 * reversed, negative or not finite.
 */
export function loopSpan(loop: LoopRange | undefined, tempo: TempoMap | undefined, speed: number): LoopSpan | undefined {
  if (loop === undefined || tempo === undefined) return undefined;
  if (!Number.isFinite(loop.a) || !Number.isFinite(loop.b) || loop.a < 0 || loop.a >= loop.b) return undefined;
  const a = playSeconds(tempo, loop.a, speed);
  const b = playSeconds(tempo, loop.b, speed);
  return b > a ? { a, b } : undefined;
}

/** Slack when fetching candidates of a shifted pass; the exact test is on the final time. */
const PAD = 1e-6;

/** The event cut to `duration` seconds (an automation is cut with it). */
export function clipEvent<E extends AudioEvent>(e: E, duration: Seconds): E {
  if (e.voice === "guitar") {
    const { pitchAutomation, ...rest } = e;
    const clipped = pitchAutomation === undefined ? undefined : clipAutomation(pitchAutomation, duration);
    return { ...rest, duration, ...(clipped === undefined ? {} : { pitchAutomation: clipped }) } as E;
  }
  return { ...e, duration };
}

/**
 * Plans the window `[t0, t1)` from a source of events, with an optional loop.
 *
 * `query(lo, hi)` returns the source's events that start in `[lo, hi)` on the
 * unlooped clock, in time order. Without a loop that is the answer. With one,
 * an event that would cross `b` is cut at `b`; each later pass replays the
 * events that start in `[a, b)`, shifted by whole loop lengths. An event's
 * time depends only on the event and its pass, never on the window, so
 * consecutive windows neither drop nor duplicate one.
 */
export function planLooped<E extends AudioEvent>(
  query: (lo: Seconds, hi: Seconds) => E[],
  span: LoopSpan | undefined,
  t0: Seconds,
  t1: Seconds,
): E[] {
  if (!(t0 < t1) || !Number.isFinite(t0) || !Number.isFinite(t1)) return [];
  if (span === undefined) return query(t0, t1);

  const out: E[] = [];
  const cut = (e: E): E => (e.time + e.duration > span.b ? clipEvent(e, span.b - e.time) : e);

  // Pass 0: the clock before the loop's first jump.
  for (const e of query(t0, Math.min(t1, span.b))) out.push(cut(e));

  // Passes 1, 2, ...: the loop body again, one loop length later each time.
  if (t1 > span.b) {
    const length = span.b - span.a;
    const first = Math.max(1, Math.floor((t0 - span.b) / length));
    const last = Math.ceil((t1 - span.a) / length);
    for (let k = first; k <= last; k++) {
      const shift = k * length;
      const lo = Math.max(span.a, t0 - shift - PAD);
      const hi = Math.min(span.b, t1 - shift + PAD);
      if (!(lo < hi)) continue;
      for (const e of query(lo, hi)) {
        const time = e.time + shift;
        if (time < t0 || time >= t1) continue;
        out.push({ ...cut(e), time });
      }
    }
  }
  return out.sort((x, y) => x.time - y.time);
}
