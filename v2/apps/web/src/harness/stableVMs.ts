/**
 * Stable view-models (stub): see the implementation commit.
 */

import type { Instrument, LoopRange, NeckVM, TabRibbonVM, Timeline } from "@gt/contracts";

export interface StableVMs {
  neck(instrument: Instrument, loFret: number, hiFret: number, orientation: "horizontal" | "vertical", handedness: "right" | "left"): NeckVM;
  ribbon(timeline: Timeline, startTick: number, endTick: number, loop: LoopRange | undefined, tick: number): TabRibbonVM;
}

export function createStableVMs(): StableVMs {
  throw new Error("createStableVMs: not implemented");
}
