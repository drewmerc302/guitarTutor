/** Where the player was in the songs and in the saved practice, for coming back from one of them. It is gone with the page: the next visit starts at the top. */

import type { ItemKind, Shelf } from "../../session";
import type { SongKind } from "./itemType";

/** What the songs are narrowed to; "all" where they are not. The list that is shown and the order are kept on the device, by the session. */
export interface Filters {
  songs: SongKind | "all";
  file: string;
  artist: string;
  only: "unplayed" | "marked" | "all";
}

export interface Place {
  search: string;
  kind: ItemKind | null;
  filters: Filters;
  /** The first row in the window, counted from 0, and how far under the window's top edge it began, px; `null` at the top of the page. */
  row: { at: number; top: number } | null;
}

/**
 * The addresses a place is kept on, by the two sections of the top bar: the songs with the player and the page of a song's words, what was
 * saved with the rest of Practice. The player is with both: something saved long ago opens in it.
 */
const SECTION: Readonly<Record<Shelf, RegExp>> = {
  songs: /^#\/(library|songs|play|practice\/songs)$/,
  saved: /^#\/(saved|play|progress|practice(?!\/songs$)(\/.*)?)$/,
};

const kept = new Map<Shelf, Place>();

/** Forgets the places of the sections the player is not in. */
function look(): void {
  for (const shelf of [...kept.keys()]) if (!SECTION[shelf].test(window.location.hash)) kept.delete(shelf);
  if (kept.size === 0) window.removeEventListener("hashchange", look);
}

/** Keeps the place until the player goes to another section. The address is that of the next page already. */
export function keepPlace(shelf: Shelf, place: Place): void {
  kept.set(shelf, place);
  window.addEventListener("hashchange", look);
  look();
}

export const placeIn = (shelf: Shelf): Place | undefined => kept.get(shelf);
export const forgetPlace = (shelf: Shelf): void => void kept.delete(shelf);

const rowsOf = (root: HTMLElement): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(".lib-list > li")];

/** The row at the top of the window now. */
export function rowInView(root: HTMLElement): Place["row"] {
  if (window.scrollY <= 0) return null;
  const rows = rowsOf(root);
  // Under the last row (among what was deleted) it is the last one, some way above the window.
  const found = rows.findIndex((r) => r.getBoundingClientRect().bottom > 0);
  const at = found < 0 ? rows.length - 1 : found;
  const row = rows[at];
  return row === undefined ? null : { at, top: row.getBoundingClientRect().top };
}

/** Scrolls so that the row is where it was; to the top of the page for none. */
export function showRow(root: HTMLElement, row: Place["row"]): void {
  const rows = rowsOf(root);
  const at = row === null ? 0 : Math.min(row.at, rows.length - 1);
  const there = rows[at];
  if (row === null || there === undefined) return window.scrollTo(0, 0);
  // Rows off the screen take the room the stylesheet guesses for them. Each one above takes the room it needs, or the page would move once they are guessed.
  const above = rows.slice(0, at + 1);
  for (const r of above) r.style.contentVisibility = "visible";
  const heights = above.map((r) => {
    const { paddingTop, paddingBottom } = getComputedStyle(r);
    return r.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom);
  });
  above.forEach((r, i) => {
    r.style.containIntrinsicSize = `auto ${String(heights[i] ?? 0)}px`;
    r.style.contentVisibility = "";
  });
  window.scrollBy(0, there.getBoundingClientRect().top - row.top);
}
