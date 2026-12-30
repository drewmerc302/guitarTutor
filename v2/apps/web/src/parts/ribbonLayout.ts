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

/** The bar numbers move down this far to share the row of the marks over the notes (the row's middle is `MARK_ROW`). */
const SHARED_LIFT = MARK_ROW - BAR_ROW;
/** Or this far, to stand just over the first line where there is nothing over the notes. */
const ALONE_LIFT = 29;
/** What is cut off the top of the tab where its bar numbers share the row of the marks, and where they stand alone over the staff. */
const SHARED_TOP = 24;
const ALONE_TOP = 28;
/** What is cut off the foot (it is `FOOT` less what is under the last line): everything where there is no span (palm mute, let ring), the least of it where there is. */
const BARE_FOOT = 20;
const SPAN_FOOT = 4;

/** What the bars on the page hold that needs room over the staff and under it. */
export interface RibbonNeeds {
  /** Marks over the notes: a bend with its amount, a release, a tap. */
  marks: boolean;
  /** Lighter marks over the first line: a slur, a vibrato, a harmonic. */
  light: boolean;
  /** A bar number would stand under or over one of the marks if it shared their row. */
  crowded: boolean;
  /** Palm muting or let ring, written under the last line. */
  spans: boolean;
}

export const NO_NEEDS: RibbonNeeds = { marks: false, light: false, crowded: false, spans: false };

/** The needs of both, so that a layout that has had to give room once keeps it (nothing moves back while a piece plays). */
export const both = (a: RibbonNeeds, b: RibbonNeeds): RibbonNeeds => ({ marks: a.marks || b.marks, light: a.light || b.light, crowded: a.crowded || b.crowded, spans: a.spans || b.spans });

export const sameNeeds = (a: RibbonNeeds, b: RibbonNeeds): boolean => a.marks === b.marks && a.light === b.light && a.crowded === b.crowded && a.spans === b.spans;

/** A bar number stands from 7 to 41 pixels right of its bar line (two figures), or, where a mark is there, the same distance left of it. */
const NUMBER_FROM = 7;
const NUMBER_TO = 41;
/** A mark over the notes reaches this far left of its fret number, and, past the end of its span, right of it (the arrow of a bend and its amount). */
const MARK_LEFT = 4;
const MARK_RIGHT = 41;
/** How far outside the ribbon something still counts as in sight. */
const MARK_REACH = 40;

/** Which side of its bar line a bar number stands on in the row it shares with the marks over the notes. */
export type NumberSide = "right" | "left";

type Glyphs = readonly TabRibbonVM["glyphs"][number][];
type Bars = readonly Pick<RibbonBar, "x0" | "x1" | "columns">[];
/** A figure of a fret number is 10 px across; a left bar number must not stand on the figures of the last notes of the bar before. */
const FIGURE = 10;

/** Where the fret numbers on the first line stand across (the ones that reach up to the row of the bar numbers), in the pixels of the window. */
function figureBoxes(bars: Bars, wide: number): [number, number][] {
  const boxes: [number, number][] = [];
  for (const bar of bars)
    for (const column of bar.columns) {
      const top = column.frets.filter((f) => f.string === 1);
      const longest = Math.max(0, ...top.map((f) => f.text.length));
      if (longest > 0) boxes.push([column.x * wide - (FIGURE * longest) / 2, column.x * wide + (FIGURE * longest) / 2]);
    }
  return boxes;
}

/**
 * Where a mark stands in the shared row, across, in the pixels of the window, or null where it is not in that row:
 * a bend, a release or a tap reach on both sides of their number; the label of a slur (H, P), a vibrato and a harmonic
 * are written over the first line only, and so reach the row from there.
 */
function markBox(g: Glyphs[number], wide: number): [number, number] | null {
  const [from, to] = [g.x * wide, Math.max(g.x, g.x2 ?? g.x) * wide];
  if (g.kind === "bend" || g.kind === "release" || g.kind === "tap") return [from - MARK_LEFT, to + MARK_RIGHT];
  if (g.string !== 1) return null;
  if (g.kind === "slur") return [(from + to) / 2 - 8, (from + to) / 2 + 8];
  if (g.kind === "vibrato") return [from + 11, Math.max(to - 14, from + 31)];
  if (g.kind === "harmonic") return [from - 6, from + 6];
  return null;
}

/** The two places a bar number can stand beside its bar line, across: right of it, and left of it. */
export function numberBoxes(x0: number, wide: number): Record<NumberSide, [number, number]> {
  const line = x0 * wide - LEAD;
  return { right: [line + NUMBER_FROM, line + NUMBER_TO], left: [line - NUMBER_TO, line - NUMBER_FROM] };
}

/**
 * The side of its bar line a bar number stands on, in the row shared with the marks: right (as ever) unless a mark is
 * there, then left, where nothing is; null where both sides have a mark (the bar number then keeps a row of its own).
 * Never left where that would be off the left of the drawing (the first bar).
 */
export function numberSide(x0: number, glyphs: Glyphs, wide: number, bars: Bars = []): NumberSide | null {
  const boxes = glyphs.map((g) => markBox(g, wide)).filter((b): b is [number, number] => b !== null);
  const free = (at: [number, number], among: readonly [number, number][]): boolean => !among.some(([from, to]) => from < at[1] && to > at[0]);
  const { right, left } = numberBoxes(x0, wide);
  if (free(right, boxes)) return "right";
  // Left of the bar line are also the figures of the bar before it, on the first line.
  const figures = figureBoxes(
    bars.filter((b) => b.x1 <= x0 + 1e-6),
    wide,
  );
  return left[0] >= 0 && free(left, [...boxes, ...figures]) ? "left" : null;
}

/** What the bars and glyphs of a ribbon window need, drawn `wide` pixels across; with `view`, only what is in sight: the page's left end and the pixels across the ribbon. */
export function ribbonNeeds(all: Pick<TabRibbonVM, "bars" | "glyphs">, wide: number, view?: { page: number; width: number }): RibbonNeeds {
  const inSight = (from: number, to: number): boolean => view === undefined || (view.page + to * wide + MARK_REACH > 0 && view.page + from * wide - MARK_REACH < view.width);
  const ribbon = { bars: all.bars.filter((b) => inSight(b.x0, b.x0)), glyphs: all.glyphs.filter((g) => inSight(g.x, g.x2 ?? g.x)) };
  const crowded = ribbon.bars.some((bar) => numberSide(bar.x0, ribbon.glyphs, wide, ribbon.bars) === null);
  return {
    marks: ribbon.glyphs.some((g) => g.kind === "bend" || g.kind === "release" || g.kind === "tap"),
    light: ribbon.glyphs.some((g) => g.kind === "slur" || g.kind === "vibrato" || g.kind === "harmonic"),
    crowded,
    spans: ribbon.glyphs.some((g) => g.kind === "palm-mute" || g.kind === "let-ring"),
  };
}

/** How the tab is trimmed: the bar numbers move down `lift`, and `top` and `bottom` of the drawing are left off, all in its own pixels. The staff and the digits are never touched. */
export interface RibbonTrim {
  lift: number;
  top: number;
  bottom: number;
}

export const NO_TRIM: RibbonTrim = { lift: 0, top: 0, bottom: 0 };

/**
 * The tab trimmed to what its bars need (CX-05, on a short window): its bar numbers share the row of the marks over the
 * notes where they never meet one, and stand just over the staff where there are no marks; and the foot goes where
 * nothing is written under the last line. The tab is never drawn smaller: the dead paper goes.
 */
export function ribbonTrim(needs: RibbonNeeds): RibbonTrim {
  const bottom = needs.spans ? SPAN_FOOT : BARE_FOOT;
  if (needs.marks || needs.light) return needs.crowded ? { lift: 0, top: 0, bottom } : { lift: SHARED_LIFT, top: SHARED_TOP, bottom };
  return { lift: ALONE_LIFT, top: ALONE_TOP, bottom };
}

/** The height of the tab once trimmed, in its own pixels. */
export const trimmedHeight = (lines: number, trim: RibbonTrim): number => ribbonHeight(lines) - trim.top - trim.bottom;

/** Ticks shown across the width: two bars of four beats, or one in Stage. */
const IN_VIEW: Record<Exclude<RibbonForm, "still">, Tick> = { full: 7680, compact: 3840 };
/** Room at the ends of a still page: the first bar line, and half a fret number. */
const STILL_PAD = { left: LEAD + 6, right: 6 };
/** Where the playhead stands, as a share of the width: more of the page is still to come than has gone. */
const PLAYHEAD_AT = 0.3;
/** Where it stands on a large window (CX-09): near the left, so that more of the music ahead is on the page. */
export const PLAYHEAD_NEAR = 0.08;
/** Where it stands in Play (DX-09): a quarter of the way across, so that three quarters of the tab is what is coming. */
export const PLAYHEAD_QUARTER = 0.25;
/** Where the bar being played starts when the page turns bar by bar. */
export const PAGED_AT = LEAD + 34;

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
 * The stop a tap at `x` seeks to, when the playhead is at `here` (all in places on the page). Within `reach` of the
 * playhead it is the nearest stop of all; further left it is the nearest of those earlier than the playhead, further
 * right the nearest of those later, so that a tap to one side always goes that way, also past an empty bar whose line
 * is off the page. `undefined` when there is no stop on that side. The stop stood on is neither earlier nor later.
 */
export function tapStop(stops: readonly Stop[], x: number, here: number, reach: number): Stop | undefined {
  if (Math.abs(x - here) <= reach) return nearestStop(stops, x);
  return nearestStop(
    stops.filter((s) => (x < here ? s.x < here - EDGE : s.x > here + EDGE)),
    x,
  );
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

/** The bars a loop holds, counted from 1 as the header counts them, both included. */
export interface LoopBars {
  fromBar: number;
  toBar: number;
}

/** One of the two ends of a loop, on the tab and on the song map. */
export type LoopEnd = "start" | "end";

/** The bar an end of a loop stands at. */
export const endBar = (end: LoopEnd, loop: LoopBars): number => (end === "start" ? loop.fromBar : loop.toBar);

/** Which bars a loop holds, in words. */
export const loopBarsWords = (from: number, to: number): string => (from === to ? `bar ${String(from)}` : `bars ${String(from)} to ${String(to)}`);

/** What an end of a loop is said to be at. */
export const endValue = (end: LoopEnd, loop: LoopBars): string => `${end} of bar ${String(endBar(end, loop))}`;

/** Each end counts in bars and cannot pass the other: the start from the first bar to the end's, the end from the start's to the `last`. */
export const endRange = (end: LoopEnd, loop: LoopBars, last: number): { min: number; max: number } => (end === "start" ? { min: 1, max: loop.toBar } : { min: loop.fromBar, max: Math.max(loop.fromBar, last) });

/** The loop with one end moved to `bar`, as far as it may go: they never pass each other, a loop holds a bar at the least. */
export function movedEnd(end: LoopEnd, loop: LoopBars, bar: number, last: number): LoopBars {
  const { min, max } = endRange(end, loop, last);
  const at = Math.min(max, Math.max(min, bar));
  return end === "start" ? { fromBar: at, toBar: loop.toBar } : { fromBar: loop.fromBar, toBar: at };
}

/**
 * The loop after a key on one of its ends: a bar at a time (left and down back, right and up on), four bars with Page Up
 * and Page Down, and Home and End to the limits of that end. `undefined` for any other key.
 */
export function keyedEnd(end: LoopEnd, loop: LoopBars, key: string, last: number): LoopBars | undefined {
  const at = endBar(end, loop);
  const { min, max } = endRange(end, loop, last);
  const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, PageDown: at - 4, PageUp: at + 4, Home: min, End: max }[key];
  return to === undefined ? undefined : movedEnd(end, loop, to, last);
}

/** An end dragged to the side of the ribbon it is heading for: `side` 1 is the right one; the page's left end, its pixels across and the ribbon's; and the bar the end stood at when it was taken. */
export interface DragEdge {
  side: -1 | 1;
  page: number;
  wide: number;
  width: number;
  at: number;
}

/**
 * The bar line an end of a loop is dragged to: the nearest to `x` on the page. At the `edge` of the ribbon it is the
 * first line beyond what is in sight there, if the window of bars has one, so that a loop can grow past what is shown;
 * never one short of where the pointer is, or of where the end already stood.
 */
export function draggedBarLine(bars: readonly RibbonBar[], x: number, end: LoopEnd, edge?: DragEdge): number | undefined {
  const near = nearestBarLine(bars, x, end);
  if (edge === undefined || near === undefined) return near;
  const place = (b: RibbonBar): number => edge.page + (end === "start" ? b.x0 : b.x1) * edge.wide - LEAD;
  const beyond = edge.side > 0 ? bars.find((b) => place(b) > edge.width) : [...bars].reverse().find((b) => place(b) < 0);
  if (beyond === undefined) return near;
  return (edge.side > 0 ? Math.max : Math.min)(near, beyond.index + 1, edge.at);
}
