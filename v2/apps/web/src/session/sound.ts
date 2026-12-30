/** Sounds single notes, runs and strums outside the player, through the same audio engine. */

import type { GuitarAudioEvent, Instrument } from "@gt/contracts";
import { noteAt } from "@gt/fretboard";
import { START_LEAD_SECONDS } from "../transport";
import type { SessionDeps } from "./deps";

export interface Cell {
  string: number;
  fret: number;
}

/** Seconds a note rings. */
const RING_SECONDS = 1.6;
/** Seconds between the strings of a strum. */
const STRUM_GAP_SECONDS = 0.02;

/**
 * Plays groups of notes `every` seconds apart; the notes of one group are strummed from the lowest string. `cut` silences
 * what sounds first, and each note rings for `ring` seconds. Returns how many seconds from now the last note has rung, 0 when nothing was played.
 */
export function sound(deps: SessionDeps, instrument: Instrument, groups: readonly (readonly Cell[])[], every = 0, cut = false, ring = RING_SECONDS): number {
  const events: GuitarAudioEvent[] = [];
  groups.forEach((group, g) => {
    [...group]
      .sort((a, b) => b.string - a.string)
      .forEach((cell, i) => {
        const midi = noteAt(instrument, cell.string, cell.fret);
        if (!midi.ok) return;
        const time = g * every + i * STRUM_GAP_SECONDS;
        events.push({
          voice: "guitar",
          time,
          duration: ring,
          velocity: 0.8,
          midi: midi.value,
          string: cell.string,
          eventId: `${g}/${cell.string}`,
          harmonic: false,
        });
      });
  });
  if (events.length === 0) return 0;
  const audio = deps.audio();
  void audio.resume()?.catch(() => undefined);
  const now = audio.runtime.clock.now();
  if (cut) audio.runtime.sink.stopAll(now);
  audio.runtime.sink.schedule(events, now + START_LEAD_SECONDS);
  return START_LEAD_SECONDS + Math.max(...events.map((e) => e.time + e.duration));
}

/** Silences everything the audio engine sounds, at once, with the sink's short fade. Call it only once something has sounded: it makes the engine. */
export function silence(deps: SessionDeps): void {
  const audio = deps.audio();
  audio.runtime.sink.stopAll(audio.runtime.clock.now());
}
