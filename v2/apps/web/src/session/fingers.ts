/** The fingers of a shape as a hand holds it: one place for every box, neck and piece that shows them. */

import type { Finger, Voicing } from "@gt/contracts";
import { assignFingers } from "@gt/fretboard";

const MOST_FINGERS = 4;

/**
 * A finger laid flat stops the strings above it. Where one of those has to ring open, as in an open A, each note gets a
 * finger of its own; any other shape comes back as it was.
 */
export function ringing(voicing: Voicing): Voicing {
  const { frets, barres } = voicing;
  const pressed = frets.flatMap((fret, i) => (fret === null || fret === 0 ? [] : [{ i, fret }]));
  const stops = barres.some((b) => frets.slice(0, Math.min(b.fromString, b.toString) - 1).includes(0));
  if (!stops || pressed.length > MOST_FINGERS) return voicing;
  const order = pressed.sort((a, b) => a.fret - b.fret || b.i - a.i).map((p) => p.i);
  return { ...voicing, barres: [], fingers: frets.map((fret, i) => (fret === null ? null : fret === 0 ? 0 : ((order.indexOf(i) + 1) as Finger))) };
}

/** The shape with its fingers; `null` when it takes more than a hand has. */
export function inHand(voicing: Voicing): Voicing | null {
  const r = assignFingers(voicing);
  return r.ok ? ringing(r.value) : null;
}
