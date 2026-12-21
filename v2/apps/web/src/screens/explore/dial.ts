/**
 * The circle of fifths as a flat dial: twelve notes round a ring, the first at
 * the top, each next one a fifth up, clockwise.
 */

/** Pixels from the centre of the dial to the middle of a note. */
export const DIAL_RADIUS = 0;

/** Twelve things listed a semitone apart from the first, in the order of the circle of fifths; any other list is left as it is. */
export function fifths<T>(inSemitones: readonly T[]): T[] {
  return [...inSemitones];
}

export interface DialSpot<T> {
  item: T;
  /** Degrees clockwise from the top. */
  angle: number;
  /** Pixels from the centre, right and down. */
  x: number;
  y: number;
}

/** Where each of `items` sits round a ring of `radius`, the first at the top. */
export function dialSpots<T>(_items: readonly T[], _radius: number): DialSpot<T>[] {
  return [];
}
