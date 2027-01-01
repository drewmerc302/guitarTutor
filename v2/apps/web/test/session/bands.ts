import type { BandNote, BandPart, BandParts } from "../../src/audio/band";
import type { SessionDeps } from "../../src/session/deps";

export interface FakeBand {
  bpm: number;
  parts: Record<BandPart, boolean>;
  tempos: number[];
  /** Every note with its time on the clock. */
  played: { time: number; note: BandNote }[];
  ended: boolean;
}

/** A band that writes down what it is given. */
export function bands(): { made: FakeBand[]; host: NonNullable<SessionDeps["band"]> } {
  const made: FakeBand[] = [];
  return {
    made,
    host: () =>
      Promise.resolve(({ bpm, parts }: { bpm: number; parts: BandParts }) => {
        const band: FakeBand = { bpm, parts: { ...parts }, tempos: [bpm], played: [], ended: false };
        made.push(band);
        return {
          play(notes, origin) {
            const beat = 60 / (band.tempos.at(-1) ?? bpm);
            for (const n of notes) band.played.push({ time: origin + n.at * beat, note: n });
          },
          setPart: (part, on) => void (band.parts[part] = on),
          setTempo: (next) => void band.tempos.push(next),
          end: () => void (band.ended = true),
        };
      }),
  };
}

/** What the guitar on top plays, and what the click. */
export const leads = (band: FakeBand): { time: number; midi: number }[] => band.played.flatMap(({ time, note }) => (note.player === "lead" ? [{ time, midi: note.midi }] : []));
export const clicksOf = (band: FakeBand): number[] => band.played.flatMap(({ time, note }) => (note.player === "click" ? [time] : []));
