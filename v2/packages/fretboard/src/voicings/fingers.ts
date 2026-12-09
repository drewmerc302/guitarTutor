import type { Barre, Finger, FretNumber } from "@gt/contracts";

/** Fingers and barres for one voicing; `count` is the number of fingers used (a barre counts once). */
export interface Fingering {
  fingers: (Finger | null)[];
  barres: Barre[];
  count: number;
}

const MAX_FINGERS = 4;

/**
 * Assign fretting fingers (1 index to 4 pinky, 0 open, `null` muted; no
 * thumb) to a fret array indexed by string number minus one. `null` when the
 * shape needs more than four fingers.
 *
 * Rule: the index finger takes the lowest fretted fret. When two or more
 * strings sit at that fret inside one run of adjacent fretted strings (no
 * open or muted string between them), the index finger barres them, from the
 * lowest- to the highest-numbered string at that fret in the run with the
 * most such strings. Every other fretted note gets its own finger, in order
 * of fret and then from the lower-pitched string up, each as close as it can
 * be to "one finger per fret" from the lowest fret while leaving room for the
 * notes still to come. Fingers never cross: a higher fret always gets a
 * higher finger.
 */
export function fingerFrets(frets: readonly (FretNumber | null)[]): Fingering | null {
  const fingers: (Finger | null)[] = frets.map((f) => (f === null ? null : f === 0 ? 0 : null));
  let minF = Infinity;
  for (const f of frets) if (f !== null && f > 0 && f < minF) minF = f;
  if (minF === Infinity) return { fingers, barres: [], count: 0 };

  // Choose the barre: the run of adjacent fretted strings with the most notes at minF.
  let best: { from: number; to: number; n: number } | null = null;
  let runStart = -1;
  for (let i = 0; i <= frets.length; i++) {
    const f = i < frets.length ? frets[i] : null;
    const fretted = f !== null && f !== undefined && f > 0;
    if (fretted && runStart < 0) runStart = i;
    if (!fretted && runStart >= 0) {
      let from = -1;
      let to = -1;
      let n = 0;
      for (let j = runStart; j < i; j++) {
        if (frets[j] === minF) {
          if (from < 0) from = j;
          to = j;
          n++;
        }
      }
      if (n >= 2 && (best === null || n > best.n)) best = { from, to, n };
      runStart = -1;
    }
  }

  const barres: Barre[] = [];
  if (best !== null) {
    barres.push({ fret: minF, fromString: best.from + 1, toString: best.to + 1, finger: 1 });
    for (let j = best.from; j <= best.to; j++) if (frets[j] === minF) fingers[j] = 1;
  }

  // Remaining fretted notes, by fret, then lower-pitched string (higher number) first.
  const rest: { index: number; fret: number }[] = [];
  frets.forEach((f, index) => {
    if (f !== null && f > 0 && fingers[index] === null) rest.push({ index, fret: f });
  });
  rest.sort((a, b) => a.fret - b.fret || b.index - a.index);

  let prev = barres.length > 0 ? 1 : 0;
  for (let j = 0; j < rest.length; j++) {
    const note = rest[j] as { index: number; fret: number };
    const ideal = note.fret - minF + 1;
    const room = MAX_FINGERS - (rest.length - 1 - j);
    const finger = Math.max(prev + 1, Math.min(ideal, room));
    if (finger > MAX_FINGERS) return null;
    fingers[note.index] = finger as Finger;
    prev = finger;
  }
  return { fingers, barres, count: barres.length + rest.length };
}

/**
 * Check a given fingering (an authored one) against its frets and derive its
 * barres: a finger on several strings must hold one fret on a run of
 * adjacent strings with nothing open or muted between them. `null` when the
 * fingering is inconsistent or uses more than four fingers.
 */
export function checkFingering(
  frets: readonly (FretNumber | null)[],
  fingers: readonly (Finger | null)[],
): Fingering | null {
  if (fingers.length !== frets.length) return null;
  const strings = new Map<number, number[]>();
  for (let i = 0; i < frets.length; i++) {
    const f = frets[i] ?? null;
    const g = fingers[i] ?? null;
    if (f === null) {
      if (g !== null) return null;
    } else if (f === 0) {
      if (g !== 0) return null;
    } else {
      if (g === null || g === 0) return null;
      strings.set(g, [...(strings.get(g) ?? []), i]);
    }
  }
  if (strings.size > MAX_FINGERS) return null;
  const barres: Barre[] = [];
  for (const [finger, idx] of strings) {
    if (idx.length < 2) continue;
    const fret = frets[idx[0] as number] as number;
    const from = Math.min(...idx);
    const to = Math.max(...idx);
    for (let j = from; j <= to; j++) {
      const f = frets[j] ?? null;
      if (f === null || f < fret) return null;
      if (idx.includes(j) && f !== fret) return null;
    }
    barres.push({ fret, fromString: from + 1, toString: to + 1, finger: finger as 1 | 2 | 3 | 4 });
  }
  return { fingers: [...fingers], barres, count: strings.size };
}
