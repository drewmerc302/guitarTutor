/** What the play area has to share, in pixels of the window. */
export interface BudgetIn {
  /** Height from under the head to the top of the controls (the rest of the window). */
  room: number;
  /** The tab: as tall as it is whole, and the least its staff and digits need. */
  tab: { full: number; least: number };
  /** The neck: strings 46 px apart at the most, 26 at the least. */
  neck: { least: number; most: number };
  /** Between the tab and the neck. */
  gap: number;
}

export interface Budget {
  tab: number;
  neck: number;
  /** What the window has left once both are as tall as they can be; negative where it falls short of both at the least (the page scrolls). */
  spare: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * How the height of the play area is shared between the tab and the neck (CX-03, CX-09).
 * The tab is whole first (it never shrinks its digits); the neck takes what is
 * left, between the strings 26 and 46 px apart; where that is not enough for
 * the least of both, the tab gives up its bar numbers and then its foot (never
 * its staff and digits), and the page scrolls past that. Where there is more
 * room than both need, `spare` is left, to be split evenly above and below.
 */
export function playBudget({ room, tab, neck, gap }: BudgetIn): Budget {
  const avail = room - gap;
  const n = clamp(avail - tab.full, neck.least, neck.most);
  const t = clamp(avail - n, tab.least, tab.full);
  return { tab: t, neck: n, spare: room - gap - t - n };
}
