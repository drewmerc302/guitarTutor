/** How long the chords of a song last, from the taps of a player who went along with the recording once. */

/** The lengths of a song's chords, in beats at its own tempo. */
export interface SongTiming {
  /** The tempo of the recording, not rounded: a rounded one drifts away from it. */
  bpm: number;
  /** For each chord in order; 0 for one that was not tapped, which lasts a bar. */
  beats: readonly number[];
}

/** Without a timing already there, fewer changes than this do not tell a tempo. */
export const LEAST_CHANGES = 4;
/** The longest a chord may last: a solo over one chord. */
const MOST_BEATS = 256;
const SLOWEST = 56;
const FASTEST = 168;
/** What the app plays at (`setTempo`). */
const TEMPOS = { least: 20, most: 400 } as const;
/** How far a second tapping of the same recording may stray from the tempo of the first. */
const NEAR = 0.08;

const clampBeats = (beats: number): number => Math.min(MOST_BEATS, Math.max(1, beats));

/** How badly a tempo suits these lengths: how far they fall from whole beats, whether they are odd parts of a bar, and how unusual the tempo is. */
function misfit(seconds: readonly number[], bpm: number, barBeats: number): number {
  const beat = 60 / bpm;
  let sum = 0;
  for (const s of seconds) {
    const n = clampBeats(Math.round(s / beat));
    sum += Math.min(0.5, Math.abs(s / beat - n));
    if (n % barBeats !== 0) sum += n % (barBeats / 2) === 0 ? 0.06 : 0.12;
  }
  return sum / seconds.length + 0.05 * Math.log2(bpm / 100) ** 2;
}

/**
 * The tempo and the whole beats that lie nearest to the times (in milliseconds) at which one chord after the other began,
 * the last of them the end of the last chord. A hand is early or late by a few hundredths of a second, which the whole
 * beats take away, and the tempo is what fits all of them together. `near` is a tempo already known for the recording.
 * `null` where there is too little to go by.
 */
export function timingOf(times: readonly number[], barBeats: number, near?: number): { bpm: number; beats: number[] } | null {
  const seconds = times.slice(1).map((t, i) => (t - (times[i] ?? 0)) / 1000);
  if (seconds.length < (near === undefined ? LEAST_CHANGES : 1) || seconds.some((s) => !(s > 0))) return null;
  const [from, to] = near === undefined ? [SLOWEST, FASTEST] : [near * (1 - NEAR), near * (1 + NEAR)];
  let bpm = from;
  let least = Infinity;
  for (let each = from; each <= to; each += 0.25) {
    const cost = misfit(seconds, each, barBeats);
    if (cost < least) [least, bpm] = [cost, each];
  }
  const count = (): number[] => seconds.map((s) => clampBeats(Math.round((s * bpm) / 60)));
  let beats = count();
  for (let i = 0; i < 4; i++) {
    bpm = fit(times, beats);
    beats = count();
  }
  return { bpm: Math.round(bpm * 100) / 100, beats };
}

/** The tempo of the straight line that lies nearest to the taps, each at its beat. */
function fit(times: readonly number[], beats: readonly number[]): number {
  let at = 0;
  const places = [0, ...beats.map((n) => (at += n))];
  const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;
  const [x, y] = [mean(places), mean(times)];
  let xy = 0;
  let xx = 0;
  places.forEach((p, i) => {
    xy += (p - x) * ((times[i] ?? 0) - y);
    xx += (p - x) ** 2;
  });
  return 60_000 / (xy / xx);
}

/** The timing with the chords from `from` on tapped again. `was` keeps its tempo where some of its own lengths stay. */
export function withTaps(was: SongTiming | null, chords: number, from: number, times: readonly number[], barBeats: number): SongTiming | null {
  const last = from + times.length - 1;
  const stays = was !== null && was.beats.some((n, i) => n > 0 && (i < from || i >= last));
  const made = timingOf(times, barBeats, stays ? was.bpm : undefined);
  if (made === null) return null;
  return { bpm: stays ? was.bpm : made.bpm, beats: Array.from({ length: chords }, (_, i) => (i >= from && i < last ? (made.beats[i - from] ?? 0) : stays ? (was.beats[i] ?? 0) : 0)) };
}

/** The same lengths in time, counted in beats half or twice as long. `null` where the tempo would leave what the app plays. */
export function counted({ bpm, beats }: SongTiming, times: 0.5 | 2): SongTiming | null {
  const next = { bpm: bpm * times, beats: beats.map((n) => n * times) };
  return timingIn(next, beats.length) ?? null;
}

/** A timing as it was kept, checked; `undefined` for what is none, or one of another number of chords. */
export function timingIn(v: unknown, chords: number): SongTiming | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { bpm, beats } = v as Record<string, unknown>;
  if (typeof bpm !== "number" || !(bpm >= TEMPOS.least && bpm <= TEMPOS.most)) return undefined;
  if (!Array.isArray(beats) || beats.length !== chords) return undefined;
  // Halves come of counting again in beats twice as long.
  if (!beats.every((n): n is number => typeof n === "number" && n >= 0 && n <= 2 * MOST_BEATS && Number.isInteger(n * 2))) return undefined;
  return beats.some((n) => n > 0) ? { bpm, beats: [...beats] } : undefined;
}

/** The chord a bar goes by, from the bar each chord begins in: the first that begins in it, or the one that is held into it. */
export const chordOfBar = (of: readonly number[], bar: number): number => Math.max(0, of.includes(bar) ? of.indexOf(bar) : of.filter((b) => b < bar).length - 1);

/** The parts of a song that have chords, each at the bar it begins in. Of two that begin in one bar the later has the name there. One without a heading is where the song starts. */
export function partsByBar(sections: readonly { name: string; from: number; to: number }[], of: readonly number[]): { name: string; from: number; bar: number }[] {
  const parts = sections.flatMap((s) => (s.from === s.to ? [] : [{ name: s.name === "" ? "Start" : s.name, from: s.from, bar: of[s.from] ?? 1 }]));
  return parts.filter((s, i) => s.bar !== parts[i + 1]?.bar);
}
