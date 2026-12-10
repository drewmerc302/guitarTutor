/**
 * Stable view-models for the harness. The reference renderers memoise on the
 * references they are given, so what does not change from frame to frame must
 * be the same object: the `NeckVM` while the camera and instrument hold, and
 * the ribbon's `bars` and `glyphs` while the bar window and loop hold.
 * `tabRibbonVM` rebuilds both on every call (its window input carries the
 * playhead), so the ribbon is built once per window and loop, and each frame
 * only the playhead is computed the way `tabRibbonVM` does: linear in ticks
 * across the window, clamped to 0 to 1.
 */

import type { Instrument, LoopRange, NeckVM, TabRibbonVM, Timeline } from "@gt/contracts";
import { neckVM, tabRibbonVM } from "@gt/viewmodels";

type Orientation = "horizontal" | "vertical";
type Handedness = "right" | "left";

export interface StableVMs {
  /** The neck for a camera window; the same object while the arguments are the same (instrument by identity). */
  neck(instrument: Instrument, loFret: number, hiFret: number, orientation: Orientation, handedness: Handedness): NeckVM;
  /**
   * The ribbon for the tick window `[startTick, endTick)` and loop, with the
   * playhead at `tick`; `bars` and `glyphs` are the same arrays while the
   * timeline, window and loop are the same (timeline by identity).
   */
  ribbon(timeline: Timeline, startTick: number, endTick: number, loop: LoopRange | undefined, tick: number): TabRibbonVM;
}

export function createStableVMs(): StableVMs {
  let neckKey: { instrument: Instrument; lo: number; hi: number; orientation: Orientation; handedness: Handedness } | undefined;
  let neckCached: NeckVM | undefined;
  let ribbonKey: { timeline: Timeline; start: number; end: number; a: number | undefined; b: number | undefined } | undefined;
  let ribbonCached: TabRibbonVM | undefined;

  return {
    neck(instrument, lo, hi, orientation, handedness) {
      const k = neckKey;
      if (
        neckCached !== undefined &&
        k !== undefined &&
        k.instrument === instrument &&
        k.lo === lo &&
        k.hi === hi &&
        k.orientation === orientation &&
        k.handedness === handedness
      ) {
        return neckCached;
      }
      neckKey = { instrument, lo, hi, orientation, handedness };
      neckCached = neckVM({ instrument, viewport: { loFret: lo, hiFret: hi }, orientation, handedness });
      return neckCached;
    },

    ribbon(timeline, start, end, loop, tick) {
      const k = ribbonKey;
      if (ribbonCached === undefined || k === undefined || k.timeline !== timeline || k.start !== start || k.end !== end || k.a !== loop?.a || k.b !== loop?.b) {
        ribbonKey = { timeline, start, end, a: loop?.a, b: loop?.b };
        ribbonCached = tabRibbonVM(timeline, { startTick: start, endTick: end, tick: start }, loop ?? null);
      }
      const length = end - start;
      const playheadX = length > 0 ? Math.min(1, Math.max(0, (tick - start) / length)) : 0;
      return { ...ribbonCached, playheadX };
    },
  };
}
