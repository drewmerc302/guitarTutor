import type { RibbonBar, TabRibbonVM, Tick } from "@gt/contracts";

/**
 * How the ribbon is shown: `full` scrolls under the playhead and takes a loop,
 * `compact` is one bar of it for Stage, `still` is the whole window fitted to
 * the width, for a preview.
 */
export type RibbonForm = "full" | "compact" | "still";

/** The ticks a ribbon view-model was built for: 0 to 1 across it is `startTick` to `endTick`. */
export interface RibbonSpan {
  startTick: Tick;
  endTick: Tick;
}

/** Where the page (its left end) and the playhead are, in pixels from the left of the ribbon. */
export interface PagePlace {
  page: number;
  playhead: number;
}

/** A place a loop can start or end and a tap can seek to: a bar line or a note. */
export interface Stop {
  tick: Tick;
  x: number;
  /** Bar number, from 1. */
  bar: number;
  /** Which note (or chord) of the bar starts here, from 1; null on a bar line. */
  note: number | null;
}

export const ribbonHeight: (lines: number) => number = () => Number.NaN;

export const pageWidth: (span: RibbonSpan, width: number, form: RibbonForm, ticksInView?: number) => number = () => Number.NaN;

export const barAt: (bars: readonly RibbonBar[], x: number) => RibbonBar | undefined = () => undefined;

export const pagePlace: (ribbon: Pick<TabRibbonVM, "bars" | "playheadX">, width: number, wide: number, form: RibbonForm, paged: boolean) => PagePlace = () => ({ page: Number.NaN, playhead: Number.NaN });

export const stopsOf: (bars: readonly RibbonBar[], span: RibbonSpan) => Stop[] = () => [];

export const nearestStop: (stops: readonly Stop[], x: number) => Stop | undefined = () => undefined;

export const stretchAt: (stops: readonly Stop[], x: number) => number = () => Number.NaN;

export const stepStop: (stops: readonly Stop[], tick: Tick, direction: 1 | -1, by: "note" | "bar") => Stop | undefined = () => undefined;

export const stopName: (stop: Stop, end: "start" | "end") => string = () => "";
