/**
 * The circle of fifths as a flat dial: twelve notes round a ring, the first at
 * the top, each next one a fifth up, clockwise.
 */

/** Pixels from the centre of the dial to the middle of a note: neighbours are then 72 pixels apart, room for a target of 44 with a gap. */
export const DIAL_RADIUS = 140;

/** Twelve things listed a semitone apart from the first, in the order of the circle of fifths; any other list is left as it is. */
export function fifths<T>(inSemitones: readonly T[]): T[] {
  if (inSemitones.length !== 12) return [...inSemitones];
  // A fifth is seven semitones, and seven is its own inverse round twelve.
  return inSemitones.map((_, i) => inSemitones[(7 * i) % 12] as T);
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
export function dialSpots<T>(items: readonly T[], radius: number): DialSpot<T>[] {
  return items.map((item, i) => {
    const angle = (360 * i) / items.length;
    const rad = (angle * Math.PI) / 180;
    return { item, angle, x: radius * Math.sin(rad), y: -radius * Math.cos(rad) };
  });
}
