/**
 * Fitting the read beats into their bars. A bar whose read lengths add up to the time signature keeps them. One that
 * does not has its beats stretched to fill the bar (when the lengths are in the right range), or spaced by where they
 * sit across the page. Such a bar is marked `rhythmOk = false`: the report lists it, and the player is told its timing
 * is a guess.
 */

import { barLength, beatTicks, type Bar, type Song } from "./model";

/** Ticks a bar's lengths may be off by and still count as adding up. */
const ADD_UP_TOLERANCE = 30;

/** Smallest length given to a beat when the rhythm is a guess. */
const MIN_TICKS = 60;

/** Sets each beat's onset (and, for a guessed bar, its length) inside the bar. */
export function fitBar(bar: Bar): void {
  const length = barLength(bar);
  let t = 0;
  for (const b of bar.beats) {
    b.onset = t;
    t += beatTicks(b) ?? 0;
  }
  // A bar with nothing in it is a whole-bar rest: there is no rhythm to guess.
  if (bar.beats.length === 0 || Math.abs(t - length) <= ADD_UP_TOLERANCE) {
    bar.rhythmOk = true;
    return;
  }
  bar.rhythmOk = false;
  if (t > 0 && length / t >= 0.5 && length / t <= 2) {
    // Lengths were read but do not add up: keep their proportions, stretch them to the bar.
    const k = length / t;
    for (const b of bar.beats) b.onset = Math.round(((b.onset ?? 0) * k) / 60) * 60;
    bar.beats.forEach((b, i) => {
      const before = bar.beats[i - 1];
      if (before !== undefined && (b.onset ?? 0) <= (before.onset ?? 0)) b.onset = (before.onset ?? 0) + 60;
    });
    guessLengths(bar, length);
    return;
  }
  // Spaced by where they sit across the page, to a sixteenth.
  const width = Math.max(bar.x1 - bar.x0, 1);
  const pad = width * 0.04;
  for (const b of bar.beats) {
    const frac = (b.x - bar.x0 - pad) / (width - 2 * pad);
    b.onset = Math.round((Math.min(Math.max(frac, 0), 0.999) * length) / 240) * 240;
  }
  bar.beats.forEach((b, i) => {
    const before = bar.beats[i - 1];
    if (before !== undefined && (b.onset ?? 0) <= (before.onset ?? 0)) b.onset = (before.onset ?? 0) + 120;
  });
  // More beats than the bar has room for that way (a typed line of tab without bar lines): evenly, one after another.
  if ((bar.beats[bar.beats.length - 1]?.onset ?? 0) > length - MIN_TICKS) {
    bar.beats.forEach((b, i) => (b.onset = Math.floor(((i / bar.beats.length) * length) / MIN_TICKS) * MIN_TICKS));
  }
  guessLengths(bar, length);
}

/** Each beat lasts until the next one starts; the last until the end of the bar. */
function guessLengths(bar: Bar, length: number): void {
  bar.beats.forEach((b, i) => {
    const next = bar.beats[i + 1];
    const end = next === undefined ? length : (next.onset ?? 0);
    b.dur = Math.max(end - (b.onset ?? 0), MIN_TICKS);
    b.base = null;
    b.dots = 0;
    b.tuplet = null;
  });
}

/**
 * Carries time signatures forward (or infers a missed one from the lengths, when they clearly fill another common
 * meter), then fits every bar.
 */
export function fitBars(song: Song): void {
  let ts: [number, number] = [4, 4];
  for (const bar of song.bars) {
    if (bar.timeSigRead) {
      ts = bar.timeSig;
    } else {
      const total = bar.beats.reduce((sum, b) => sum + (beatTicks(b) ?? 0), 0);
      for (const cand of [
        [4, 4],
        [2, 4],
        [3, 4],
      ] as const) {
        if (!(cand[0] === ts[0] && cand[1] === ts[1]) && Math.abs(total - cand[0] * 960) <= 60 && Math.abs(total - ts[0] * 960) > 400) {
          ts = [cand[0], cand[1]];
          break;
        }
      }
    }
    bar.timeSig = ts;
    fitBar(bar);
  }
}
