/** Moving a chord: by keys and by dragging. */

/** The place a key moves the chord at `index` to, `null` when it does not move it. */
export function keyMove(key: string, index: number, count: number): number | null {
  let to: number;
  switch (key) {
    case "ArrowLeft":
    case "ArrowUp":
      to = index - 1;
      break;
    case "ArrowRight":
    case "ArrowDown":
      to = index + 1;
      break;
    case "Home":
      to = 0;
      break;
    case "End":
      to = count - 1;
      break;
    default:
      return null;
  }
  return to < 0 || to >= count || to === index ? null : to;
}

/** Where one chord of the lane is on the page. */
export interface Cell {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Rows weigh double: a chord on the next row is further away than one beside it. */
const ROW_WEIGHT = 2;

/**
 * The place a dragged chord lands in, counted among the chords without it: beside the one
 * nearest to the pointer, on the side the pointer is on. The lane wraps, so rows count.
 */
export function dropIndex(point: { x: number; y: number }, cells: readonly Cell[], draggedId: string): number {
  const others = cells.filter((c) => c.id !== draggedId);
  let best = -1;
  let bestDistance = Number.POSITIVE_INFINITY;
  others.forEach((c, i) => {
    const dx = point.x - (c.x + c.width / 2);
    const dy = ROW_WEIGHT * (point.y - (c.y + c.height / 2));
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  const nearest = others[best];
  return nearest === undefined ? 0 : best + (point.x > nearest.x + nearest.width / 2 ? 1 : 0);
}

/** What is said after a chord has moved. */
export function movedWords(name: string, to: number, count: number): string {
  return `${name} is now chord ${String(to + 1)} of ${String(count)}.`;
}

/** What is said when a chord cannot move further. */
export function edgeWords(name: string, side: "first" | "last"): string {
  return `${name} is already the ${side} chord.`;
}

/** The end a key tried to push a chord past, `null` when the key is not a move or the chord can go that way. */
export function keyEdge(key: string, index: number, count: number): "first" | "last" | null {
  if ((key === "ArrowLeft" || key === "ArrowUp" || key === "Home") && index === 0) return "first";
  if ((key === "ArrowRight" || key === "ArrowDown" || key === "End") && index === count - 1) return "last";
  return null;
}
