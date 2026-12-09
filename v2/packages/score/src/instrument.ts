import type { Instrument, Track } from "@gt/contracts";

/**
 * The instrument a track is played on: tuning (MIDI numbers from string 1 to string N), capo and
 * fret count, as a copy the caller may change freely.
 * @public
 */
export function trackInstrument(track: Track): Instrument {
  const { tuning, capo, frets } = track.instrument;
  return { tuning: [...tuning], capo, frets };
}
