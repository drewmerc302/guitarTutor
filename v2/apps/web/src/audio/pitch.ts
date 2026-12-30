/** How high one plucked string sounds: how far its wave must be shifted to lie on itself again. */

/** The lowest and the highest note listened for: from under a string tuned well down to over the thinnest one tuned up. */
const LOWEST_HZ = 50;
const HIGHEST_HZ = 520;
/** The loudness under which it is the room that is heard and not a string (root mean square; 1 is the loudest there is). */
const QUIET = 0.002;
/** How alike the wave and its shifted copy must be, 1 being the same: a string is over it, speech and strums mostly under. */
const CLEAR = 0.88;
/** The shortest shift that is about as good as the best one is the period; the longer ones are two and three of it. */
const NEARLY = 0.92;

/** Samples that {@link pitchOf} needs at a sample rate: a few periods of the lowest note. */
export const PITCH_SAMPLES = 4096;

/** The pitch in hertz of the note in `samples`, or `null` when there is no single clear one. */
export function pitchOf(samples: Float32Array, rate: number): number | null {
  const longest = Math.ceil(rate / LOWEST_HZ);
  const shortest = Math.floor(rate / HIGHEST_HZ);
  const span = samples.length - longest - 1;
  if (span < longest) return null;
  let sum = 0;
  for (const x of samples) sum += x;
  const middle = sum / samples.length;
  const wave = samples.map((x) => x - middle);
  let power = 0;
  for (const x of wave) power += x * x;
  if (Math.sqrt(power / wave.length) < QUIET) return null;

  let still = 0;
  for (let i = 0; i < span; i++) still += (wave[i] ?? 0) ** 2;
  // The same for the shifted copy, kept up to date as it moves along.
  let moved = still;
  const alike = new Float32Array(longest + 2);
  for (let shift = 0; shift <= longest + 1; shift++) {
    let product = 0;
    for (let i = 0; i < span; i++) product += (wave[i] ?? 0) * (wave[i + shift] ?? 0);
    alike[shift] = still + moved === 0 ? 0 : (2 * product) / (still + moved);
    moved += (wave[span + shift] ?? 0) ** 2 - (wave[shift] ?? 0) ** 2;
  }

  // A shift of next to nothing is always alike: the search begins where the wave has once been unlike itself.
  let from = 1;
  while (from < longest && (alike[from] ?? 0) > 0) from++;
  let best = 0;
  for (let shift = Math.max(from, shortest); shift <= longest; shift++) best = Math.max(best, alike[shift] ?? 0);
  if (best < CLEAR) return null;
  for (let shift = Math.max(from, shortest); shift <= longest; shift++) {
    const [before, here, after] = [alike[shift - 1] ?? 0, alike[shift] ?? 0, alike[shift + 1] ?? 0];
    if (here < best * NEARLY || here < before || here < after) continue;
    // The top lies between two samples: it is that of the curve through the three.
    const bend = before - 2 * here + after;
    return rate / (shift + (bend === 0 ? 0 : (before - after) / (2 * bend)));
  }
  return null;
}

