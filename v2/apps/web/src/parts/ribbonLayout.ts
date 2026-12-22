import type { RibbonBar, TabRibbonVM, Tick } from "@gt/contracts";
import { round } from "./type";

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

/** Pixels between two tab lines. */
export const LINE_GAP = 21;
/** Middles of the rows above the staff: bar numbers with the loop, then what is written over the notes. */
export const BAR_ROW = 13;
export const MARK_ROW = 36;
/** Where the arrow of a bend ends, just under its amount. */
export const BEND_TOP = 46;
/** The first tab line. */
export const STAFF_TOP = 66;
/** Middle of the row under the staff (palm muting, let ring), from the last line. */
const SPAN_ROW = 19;
const FOOT = 32;

/** Bar lines and the ends of a loop are drawn this far before the note that starts there, as on a printed page. */
export const LEAD = 18;

export const lineY = (string: number): number => STAFF_TOP + (string - 1) * LINE_GAP;
export const spanRowY = (lines: number): number => lineY(lines) + SPAN_ROW;

/** Height of the drawing in pixels, for a number of tab lines. */
export const ribbonHeight = (lines: number): number => lineY(Math.max(1, lines)) + FOOT;

/** How far a fret number reaches above and below its line, with a pixel to spare. */
const DIGIT_BELOW = 11;
/** And above it. */
const DIGIT_ABOVE = 10;
/** The first row cut where the tab has less height than it has: the bar numbers, which are over the staff and end at 24. What is written over the notes (a bend's amount) starts under it. */
const TOP_KEEP = 24;

/** The least height of the tab, in its own pixels: the staff with the fret numbers on its first and last lines whole. */
export const RIBBON_LEAST = (lines: number): number => lineY(Math.max(1, lines)) + DIGIT_BELOW - (STAFF_TOP - DIGIT_ABOVE);

/**
 * The part of the tab that is shown where the room has less height than the
 * tab: it is never drawn smaller (its digits keep their size); what does not fit is cut, the bar numbers
 * first, then more of the top, and the foot last. `height` and `top` are in the pixels of the
 * window: the tab drawn at `scale` is `ribbonHeight` times that tall, and `top` of it is cut off its top.
 * It is never shorter than `RIBBON_LEAST`: the page scrolls then.
 */
export function ribbonCrop(lines: number, room: number, scale: number): { height: number; top: number } {
  const full = ribbonHeight(lines);
  const own = Math.max(RIBBON_LEAST(lines), Math.min(full, room / scale));
  const excess = full - own;
  const keeps = lineY(Math.max(1, lines)) + DIGIT_BELOW;
  // The top is cut no further than the first line's digits, and the foot no further than the last line's.
  const top = Math.min(Math.max(TOP_KEEP, keeps - own), STAFF_TOP - DIGIT_ABOVE, excess);
  return { height: own * scale, top: top * scale };
}

/** Ticks shown across the width: two bars of four beats, or one in Stage. */
const IN_VIEW: Record<Exclude<RibbonForm, "still">, Tick> = { full: 7680, compact: 3840 };
/** Room at the ends of a still page: the first bar line, and half a fret number. */
const STILL_PAD = { left: LEAD + 6, right: 6 };
/** Where the playhead stands, as a share of the width: more of the page is still to come than has gone. */
const PLAYHEAD_AT = 0.3;
/** Where it stands on a large window (CX-09): near the left, so that more of the music ahead is on the page. */
export const PLAYHEAD_NEAR = 0.08;
/** Where the bar being played starts when the page turns bar by bar. */
const PAGED_AT = LEAD + 34;

/** Pixels of the page across the view-model's window (its 0 to 1). */
export function pageWidth(span: RibbonSpan, width: number, form: RibbonForm, ticksInView?: number): number {
  if (form === "still") return Math.max(0, width - STILL_PAD.left - STILL_PAD.right);
  return round(((span.endTick - span.startTick) / (ticksInView ?? IN_VIEW[form])) * width);
}

/** The least room a sixteenth note has across, so that the fret numbers of two of them side by side never touch: two figures are 20 px, and the line shows between them. */
export const SIXTEENTH_PX = 32;

/** Ticks of a sixteenth note: 960 to the quarter. */
const SIXTEENTH = 240;

/**
 * Ticks across a ribbon `width` pixels wide in `form`: two bars, one in Stage,
 * unless that would give a sixteenth note less than `SIXTEENTH_PX`; then less,
 * round the playhead, down to half a bar. Faster notes than sixteenths may still
 * come close.
 */
export function ticksInViewFor(width: number, form: Exclude<RibbonForm, "still">): number {
  const room = Math.floor((width / SIXTEENTH_PX) * SIXTEENTH);
  return Math.max(IN_VIEW.compact / 2, Math.min(IN_VIEW[form], room));
}

const EDGE = 1e-6;

/** The bar a place on the page is in. */
export function barAt(bars: readonly RibbonBar[], x: number): RibbonBar | undefined {
  let found = bars[0];
  for (const bar of bars) if (bar.x0 <= x + EDGE) found = bar;
  return found;
}

/** Where the page (its left end) and the playhead are, in pixels from the left of the ribbon. */
export interface PagePlace {
  page: number;
  playhead: number;
}

/**
 * The page moves and the playhead stands still; when the page is `paged`, the
 * bar being played stands still, the playhead crosses it, and the page turns to
 * the next bar at once. `at` is the share of the width the playhead stands at.
 */
export function pagePlace(ribbon: Pick<TabRibbonVM, "bars" | "playheadX">, width: number, wide: number, form: RibbonForm, paged: boolean, at: number = PLAYHEAD_AT): PagePlace {
  if (form === "still") return { page: STILL_PAD.left, playhead: STILL_PAD.left + ribbon.playheadX * wide };
  if (paged) {
    const page = PAGED_AT - (barAt(ribbon.bars, ribbon.playheadX)?.x0 ?? 0) * wide;
    return { page, playhead: page + ribbon.playheadX * wide };
  }
  const playhead = Math.round(width * at);
  return { page: playhead - ribbon.playheadX * wide, playhead };
}

/** The first and last bar of which something is in sight, by `RibbonBar.index`. */
export function barsInSight(bars: readonly RibbonBar[], page: number, wide: number, width: number): { first: number; last: number } | null {
  const left = page - LEAD;
  const seen = bars.filter((b) => left + b.x1 * wide > 0 && left + b.x0 * wide < width);
  const [first, last] = [seen[0], seen[seen.length - 1]];
  return first === undefined || last === undefined ? null : { first: first.index, last: last.index };
}

/** A place a tap can seek to: a bar line or a note. */
export interface Stop {
  tick: Tick;
  x: number;
  /** Bar number, from 1. */
  bar: number;
  /** Which note (or chord) of the bar starts here, from 1; null on a bar line. */
  note: number | null;
}

/** Every bar line and note of the window, in order. A note on a bar line counts as the bar line. */
export function stopsOf(bars: readonly RibbonBar[], span: RibbonSpan): Stop[] {
  const tickOf = (x: number): Tick => Math.round(span.startTick + x * (span.endTick - span.startTick));
  const out = new Map<Tick, Stop>();
  for (const bar of bars) {
    const line: Stop = { tick: tickOf(bar.x0), x: bar.x0, bar: bar.index + 1, note: null };
    out.set(line.tick, line);
    bar.columns.forEach((c, i) => {
      if (!out.has(c.tick)) out.set(c.tick, { tick: c.tick, x: c.x, bar: bar.index + 1, note: i + 1 });
    });
  }
  const last = bars[bars.length - 1];
  if (last !== undefined) out.set(tickOf(last.x1), { tick: tickOf(last.x1), x: last.x1, bar: last.index + 2, note: null });
  return [...out.values()].sort((a, b) => a.tick - b.tick);
}

/** The stop nearest to a place on the page. */
export function nearestStop(stops: readonly Stop[], x: number): Stop | undefined {
  let best: Stop | undefined;
  for (const s of stops) if (best === undefined || Math.abs(s.x - x) < Math.abs(best.x - x)) best = s;
  return best;
}

/**
 * The number (from 1) of the bar whose line is nearest to a place on the page,
 * for an end of a loop: a start goes to the line that opens a bar, an end to the
 * one that closes a bar. A start is never the line that closes the last bar.
 */
export function nearestBarLine(bars: readonly RibbonBar[], x: number, end: "start" | "end"): number | undefined {
  let best: RibbonBar | undefined;
  const line = (b: RibbonBar): number => (end === "start" ? b.x0 : b.x1);
  for (const b of bars) if (best === undefined || Math.abs(line(b) - x) < Math.abs(line(best) - x)) best = b;
  return best === undefined ? undefined : best.index + 1;
}
