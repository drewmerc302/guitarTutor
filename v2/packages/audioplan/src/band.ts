import type { AudioSources, BandHit, BandNote, DrumAudioEvent, DrumPiece, GuitarAudioEvent, TimeRange } from "@gt/contracts";
import { DRUM_SECONDS } from "./constants.js";
import { guitarSource, velocityOf } from "./guitar.js";
import { loopSpan, planLooped } from "./loop.js";
import { clampSpeed, lowerBound, playSeconds } from "./time.js";

/** General MIDI keys of the kicks, and of the snares with the side stick and the clap; anything else is nearest to the hat. */
const KICKS: readonly number[] = [35, 36];
const SNARES: readonly number[] = [37, 38, 39, 40];

const pieceOf = (key: number): DrumPiece => (KICKS.includes(key) ? "kick" : SNARES.includes(key) ? "snare" : "hat");

/** The flags of a note that say nothing of a drum hit. */
const PLAIN = { palmMute: false, letRing: false, dead: false, staccato: false } as const;

/**
 * Events of the other tracks of a song (`sources.band`) with start times in
 * `[range.t0, range.t1)`, in time order. They are timed, looped and slowed as
 * the chosen track is, by the timeline's tempo map; without a timeline nothing
 * is planned. A note is planned like one of the guitar, with its bends, slides
 * and mutes, and says whose it is in `band`; a drum hit carries its key.
 * @public
 */
export function bandEvents(sources: AudioSources, range: TimeRange): (GuitarAudioEvent | DrumAudioEvent)[] {
  const { band, timeline } = sources;
  if (band === undefined || timeline === undefined) return [];
  const speed = clampSpeed(sources.speed);
  const { tempo } = timeline;
  const span = loopSpan(sources.loop, tempo, speed);
  const out: (GuitarAudioEvent | DrumAudioEvent)[] = [];
  band.tracks.forEach(({ notes, voice }, track) => {
    const place = ({ strum }: BandNote) => ({ track, voice, ...(strum === undefined ? {} : { strum }) });
    out.push(...planLooped((lo, hi) => guitarSource(notes, tempo, speed, lo, hi, place), span, range.t0, range.t1));
  });
  const { drums } = band;
  const seconds = (i: number): number => playSeconds(tempo, (drums[i] as BandHit).tick, speed);
  const hits = (lo: number, hi: number): DrumAudioEvent[] => {
    const found: DrumAudioEvent[] = [];
    for (let i = lowerBound(drums.length, seconds, lo); i < drums.length && seconds(i) < hi; i++) {
      const { key, accent, ghost } = drums[i] as BandHit;
      found.push({ voice: "drum", time: seconds(i), duration: DRUM_SECONDS, velocity: velocityOf({ ...PLAIN, accent, ghost }), piece: pieceOf(key), key });
    }
    return found;
  };
  out.push(...planLooped(hits, span, range.t0, range.t1));
  return out.sort((a, b) => a.time - b.time);
}
