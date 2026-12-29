import type { TabRibbonVM } from "@gt/contracts";
import { LEAD, type RibbonSpan } from "../../parts";

/**
 * The room the ribbon gives two notes side by side, in its own pixels: the least a sixteenth note has across
 * (a figure of two digits needs so that the line shows between neighbours, `SIXTEENTH_PX` in the ribbon's layout).
 * Tab text never shrinks to fit (04 section 3.1): where the notes need more room than there is, less of the piece is
 * shown, at the same size.
 */
const APART_PX = 32;
/** Where the first note stands, in the pixels of the ribbon: at the left, with its bar line at the edge of the neck over it. */
export const FIRST_NOTE_PX = 24;
/** Room after the last bar line in view, so that a bar that follows it is seen to follow. */
export const AFTER_PX = 14;
/** The least shown: half a bar of four beats. */
const LEAST_TICKS = 1920;

/** The closest two columns of notes are, as a share of the span (0 to 1); 1 where there are fewer than two. */
function closest(ribbon: Pick<TabRibbonVM, "bars">): number {
  const xs = ribbon.bars.flatMap((b) => b.columns.map((c) => c.x)).sort((a, b) => a - b);
  let least = 1;
  for (let i = 1; i < xs.length; i++) {
    const gap = (xs[i] ?? 0) - (xs[i - 1] ?? 0);
    if (gap > 1e-6 && gap < least) least = gap;
  }
  return least;
}

/**
 * Ticks across a ribbon `width` pixels wide (its own, before S) for Practice's drill: all the bars of the window when
 * they fit at the size the notes need, from the first note at the left to the right edge; otherwise as many whole bars
 * as fit, and never less than half a bar. `undefined` where there is nothing to measure (the ribbon's own default applies).
 */
export function ticksAcross(ribbon: Pick<TabRibbonVM, "bars">, span: RibbonSpan, width: number): number | undefined {
  const whole = span.endTick - span.startTick;
  const first = ribbon.bars[0];
  // What the bars have: from the first bar line to the room after the last.
  const free = width - (FIRST_NOTE_PX - LEAD) - AFTER_PX;
  if (whole <= 0 || first === undefined || free <= 0) return undefined;
  // Pixels the whole window needs so that its closest two notes are APART_PX from each other.
  const need = APART_PX / closest(ribbon);
  const barTicks = Math.max(LEAST_TICKS, (first.x1 - first.x0) * whole);
  const inFree = (ticks: number): number => Math.ceil((ticks * width) / free);
  if (need <= free) return inFree(whole);
  // Otherwise the ticks there is room for at the size the notes need, in whole bars.
  const room = Math.floor((free / need) * whole);
  const bars = Math.floor(room / barTicks);
  return inFree(Math.max(LEAST_TICKS, bars >= 1 ? bars * barTicks : room));
}

export { APART_PX };
