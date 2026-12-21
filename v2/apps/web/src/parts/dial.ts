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

/** The biggest cell: 48 pixels clears a target of 44 and leaves neighbours apart. */
export const DIAL_CELL = 48;
/** The smallest cell that is still a target. */
export const DIAL_CELL_LEAST = 44;
/** Across and down, the nearest notes of the ring are 0.366 of a radius apart: a radius of 2.75 cells keeps squares of a cell clear of each other. */
const RADIUS_IN_CELLS = 2.75;

/**
 * The ring in `room` pixels across: its radius and the size of a cell, shrunk
 * together so that cells stay at least 44 pixels and never touch, or `null`
 * where they no longer fit and the list has to do.
 */
export function dialFit(room: number): { radius: number; cell: number } | null {
  const cell = Math.min(DIAL_CELL, Math.floor(room / (2 * RADIUS_IN_CELLS + 1)));
  if (!(cell >= DIAL_CELL_LEAST)) return null;
  return { radius: Math.min(DIAL_RADIUS, (room - cell) / 2), cell };
}
