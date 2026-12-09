import type {
  ChordQualityId,
  ContextMarker,
  EventGroup,
  FretEvent,
  Instrument,
  Key,
  Lens,
  LensBase,
  Letter,
  NoteName,
  Timeline,
} from "@gt/contracts";
import { makeInstrument, TUNINGS } from "@gt/fretboard";

export function std(): Instrument {
  const r = makeInstrument(TUNINGS.standard.tuning, 0, 24);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}

export function note(letter: Letter, accidental: NoteName["accidental"] = 0): NoteName {
  return { letter, accidental };
}

export function key(letter: Letter, mode: Key["mode"], accidental: NoteName["accidental"] = 0): Key {
  return { tonic: note(letter, accidental), mode };
}

/** A lens with the defaults the tests do not care about. */
export function lens(k: Key, rest: Partial<Lens> = {}): Lens {
  return { key: k, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false, ...rest };
}

export function chordLens(k: Key, letter: Letter, quality: ChordQualityId, rest: Partial<LensBase> = {}): Lens {
  return lens(k, { chord: { root: note(letter), quality }, ...rest });
}

/** Pitch class of a marker on `inst`. */
export function pcOf(inst: Instrument, m: ContextMarker): number {
  return ((inst.tuning[m.string - 1] as number) + inst.capo + m.fret) % 12;
}

export const STEP = 480;
const BAR = 1920;

/** A timeline with one note per step on (string, fret), hand positions as given. */
export function line(
  steps: readonly ({ s: number; f: number } | null)[],
  hands: Timeline["hands"],
  inst: Instrument = std(),
): Timeline {
  const events: FretEvent[] = [];
  const groups: EventGroup[] = [];
  steps.forEach((step, beat) => {
    if (step === null) return;
    const tick = beat * STEP;
    groups.push({ tick, events: [events.length], bar: Math.floor(tick / BAR) });
    events.push({
      id: `${tick}/${step.s}`,
      tick,
      duration: STEP,
      string: step.s,
      fret: step.f,
      midi: (inst.tuning[step.s - 1] as number) + inst.capo + step.f,
      via: "pick",
      flags: { palmMute: false, letRing: false, dead: false, ghost: false, staccato: false, accent: 0 },
      src: { bar: Math.floor(tick / BAR), voice: 0, beat },
    });
  });
  const bars = Math.max(1, Math.ceil((steps.length * STEP) / BAR));
  return {
    ppq: 960,
    trackId: "t0",
    tempo: { points: [{ tick: 0, bpm: 120, seconds: 0 }] },
    bars: Array.from({ length: bars }, (_, i) => ({
      index: i,
      sourceBar: i,
      startTick: i * BAR,
      endTick: (i + 1) * BAR,
      timeSig: [4, 4] as [number, number],
    })),
    events,
    groups,
    chords: [],
    hands,
    instrument: inst,
    endTick: bars * BAR,
    confidence: { sequence: 1, timing: 1, articulation: 1 },
  };
}
