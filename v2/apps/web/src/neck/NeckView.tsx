import type { BendGaugeVM, FretEventId, MarkerVM, NeckVM, StringVM } from "@gt/contracts";
import type { ReactNode } from "react";
import type { Size } from "../reference/geometry";
import type { NeckMode } from "./look";

/**
 * The neck of direction B, Overprint. Draws the view-models it is given and
 * computes no music; put it inside an element of class `op`.
 */
export interface NeckViewProps {
  neck: NeckVM;
  markers: readonly MarkerVM[];
  strings: readonly StringVM[];
  /** Pixel size of the drawing, normally `neckSize(neck, available)`. */
  size: Size;
  /** Accessible name of the drawing; the markers inside carry their own. */
  title: string;
  mode: NeckMode;
  /**
   * Wall-clock milliseconds, supplied each frame while playing: drives the
   * note-on pulse and the 120 ms link cues. Left out (paused, static) there is
   * no pulse and link cues are always drawn.
   */
  nowMs?: number | undefined;
  /** Gauges of the bends in progress: `MarkerVM` does not carry the amount ("full"), so it comes from here. */
  bends?: readonly BendGaugeVM[] | undefined;
  /** Events with vibrato: `MarkerVM` does not say so, and with reduced motion the wobble is replaced by a badge. */
  vibrato?: readonly FretEventId[] | undefined;
  /** Overrides the `prefers-reduced-motion` setting. */
  reducedMotion?: boolean | undefined;
}

export function NeckView(props: NeckViewProps): ReactNode {
  throw new Error(`not implemented: ${props.title}`);
}
