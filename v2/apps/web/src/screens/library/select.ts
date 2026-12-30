/** Select mode (UX-13d): what is chosen. The list shows the rows; only what is shown can be chosen by Select all, and only what is shown is deleted. */

export interface Selection {
  ids: ReadonlySet<string>;
  /** The row clicked last: a shift-click chooses the rows from it to the one clicked. */
  last: string | null;
}

export const NONE: Selection = { ids: new Set(), last: null };

/** A click: the row is chosen, or not any more. */
export function toggle(sel: Selection, id: string): Selection {
  const ids = new Set(sel.ids);
  if (!ids.delete(id)) ids.add(id);
  return { ids, last: id };
}

/** A shift-click: the rows from the one clicked last to this one, both included, are chosen. With no row clicked before, or one that is not shown now, it is a plain click. */
export function rangeTo(sel: Selection, id: string, shown: readonly string[]): Selection {
  const from = sel.last === null ? -1 : shown.indexOf(sel.last);
  const to = shown.indexOf(id);
  if (from < 0 || to < 0) return toggle(sel, id);
  const [a, b] = from < to ? [from, to] : [to, from];
  return { ids: new Set([...sel.ids, ...shown.slice(a, b + 1)]), last: id };
}

/** Select all: everything the list shows now, after the search and the kind. */
export const selectAll = (shown: readonly string[]): Selection => ({ ids: new Set(shown), last: null });

/** What is chosen and shown, in the order shown. */
export const chosenIn = (sel: Selection, shown: readonly string[]): string[] => shown.filter((id) => sel.ids.has(id));

/** How many are chosen, and how many more were chosen that a search or a filter hides now: those are left alone. */
export const selectedWords = (n: number, hidden = 0): string => `${n === 0 ? "None selected" : `${String(n)} selected`}${hidden === 0 ? "" : `, ${String(hidden)} more not shown`}`;
/** `files` is how many files go with them: more than one where a song has several versions. */
export const deleteWords = (n: number, what: "song" | "item", files = n): string => `Delete ${String(n)} ${what}${n === 1 ? "" : "s"}${files === n ? "" : ` (${String(files)} files)`}`;
