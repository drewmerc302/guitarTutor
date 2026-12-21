import type { TabRibbonVM, Tick } from "@gt/contracts";
import type { ReactNode } from "react";
import type { RibbonForm, RibbonSpan } from "./ribbonLayout";

/**
 * The tab, in proportional time: equal times are equally wide. Put it inside an
 * element of class `op`.
 *
 * The page is drawn once per window and then only moved, so keep `ribbon.bars`
 * and `ribbon.glyphs` the same arrays while the window and the loop hold, and
 * pass a new `playheadX` each frame. For the page to run off both sides of the
 * ribbon the window has to go further than what is shown: from the bar before
 * the one being played to two bars after it. It must begin and end on bar lines.
 */
export interface TabRibbonProps {
  ribbon: TabRibbonVM;
  /** The ticks `ribbon` was built for. */
  span: RibbonSpan;
  /** Pixels across. The height follows from the number of strings: `ribbonHeight`. */
  width: number;
  /** Accessible name. */
  title?: string;
  form?: RibbonForm;
  /** Ticks across the width, two bars of four beats unless given (one in the compact form). Not used by the still form. */
  ticksInView?: number;
  /** Overrides the `prefers-reduced-motion` setting. */
  reducedMotion?: boolean | undefined;
  /**
   * The exact loop, as the transport has it. The view-model only draws the part
   * of it on the page; the handles need its real ends.
   */
  loop?: LoopTicks | null | undefined;
  /** A note or bar line was chosen to play from. */
  onSeek?: ((tick: Tick) => void) | undefined;
  /** A loop was drawn, or one of its ends moved. Only the full form asks for one. */
  onLoop?: ((fromTick: Tick, toTick: Tick) => void) | undefined;
}

export interface LoopTicks {
  fromTick: Tick;
  toTick: Tick;
}

export const TabRibbon: (props: TabRibbonProps) => ReactNode = () => null;
