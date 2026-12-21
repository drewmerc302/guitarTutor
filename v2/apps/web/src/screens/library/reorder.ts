/** Moving a chord: by keys and by dragging. */

/** The place a key moves the chord at `index` to, `null` when it does not move it. */
export function keyMove(_key: string, _index: number, _count: number): number | null {
  throw new Error("not built yet");
}

/** Where one chord of the lane is on the page. */
export interface Cell {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The place a dragged chord lands in, counted among the chords without it: beside the one
 * nearest to the pointer, on the side the pointer is on. The lane wraps, so rows count.
 */
export function dropIndex(_point: { x: number; y: number }, _cells: readonly Cell[], _draggedId: string): number {
  throw new Error("not built yet");
}

/** What is said after a chord has moved. */
export function movedWords(_name: string, _to: number, _count: number): string {
  throw new Error("not built yet");
}
