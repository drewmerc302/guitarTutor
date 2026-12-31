import type { AudioEvent, AudioSources } from "@gt/contracts";
import { bandEvents } from "./band.js";
import { bassEvents, compingEvents, drumEvents } from "./backing.js";
import { clickEvents, metronomeDrumEvents } from "./clicks.js";
import { guitarEvents } from "./guitar.js";

/**
 * Every audio event of `sources` that starts in the half-open window
 * `[t0, t1)` of the playback clock (seconds from tick 0 at `sources.speed`),
 * sorted by time; events that start together keep the order guitar, bass,
 * comping, click, drum, the drums of the metronome, the other tracks of the song.
 *
 * An event belongs to the window that contains its start time, so consecutive
 * windows neither drop nor duplicate an event: the events of `[a, b)` and
 * `[b, c)` together are the events of `[a, c)` (AP-1). Speed is clamped to
 * 0.25 to 1. With `sources.loop`, no event crosses the loop point: one that
 * would is cut at B, and the events that start in [A, B) play again on every
 * later pass, so the playback clock keeps counting past B. The loop is read
 * through the timeline's tempo map (else `sources.tempo`); with neither it is
 * ignored. A window that is empty, reversed or not finite plans nothing.
 *
 * Pure and deterministic; `sources` is not changed. The scheduler calls this
 * every tick with a window of a few hundred milliseconds, so the work per call
 * is a binary search per voice plus the events returned.
 * @public
 */
export function planWindow(sources: AudioSources, t0: number, t1: number): AudioEvent[] {
  const range = { t0, t1 };
  const out: AudioEvent[] = [];
  if (sources.timeline !== undefined) {
    out.push(
      ...guitarEvents(sources.timeline, range, {
        speed: sources.speed,
        ...(sources.loop === undefined ? {} : { loop: sources.loop }),
      }),
    );
  }
  out.push(...bassEvents(sources, range), ...compingEvents(sources, range), ...clickEvents(sources, range), ...drumEvents(sources, range), ...metronomeDrumEvents(sources, range), ...bandEvents(sources, range));
  return out.sort((a, b) => a.time - b.time);
}
