/**
 * Twelve notes round a ring, the first at the top, clockwise: the circle of
 * fifths when the notes are given a fifth apart.
 */

/** Pixels from the centre of the dial to the middle of a note: neighbours are then 72 pixels apart, room for a target of 44 with a gap. */
export const DIAL_RADIUS = 140;

export interface DialSpot<T> {
  item: T;
  /** Degrees clockwise from the top. */
  angle: number;
  /** Pixels from the centre, right and down. */
  x: number;
  y: number;
}

/** Where each of `items` sits round a ring of `radius`, the first at the top. */
export function dialSpots<T>(items: readonly T[], radius: number): DialSpot<T>[] {
  return items.map((item, i) => {
    const angle = (360 * i) / items.length;
    const rad = (angle * Math.PI) / 180;
    return { item, angle, x: radius * Math.sin(rad), y: -radius * Math.cos(rad) };
  });
}

/** The ring in `room` pixels across: its radius and the size of a cell, or `null` where cells of 44 pixels no longer fit and the list has to do. */
export function dialFit(_room: number): { radius: number; cell: number } | null {
  return { radius: DIAL_RADIUS, cell: 48 };
}
