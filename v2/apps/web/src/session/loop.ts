/**
 * Plays a short piece over and over with the sounds of the band: the clock of the Licks and the Technique page. It counts
 * in, plans what sounds a little ahead on the clock of the audio, and says where it is by what is heard.
 */

import { MAX_LATE_SECONDS, visualAudioTime, type Band, type BandNote } from "../audio";
import { HIDDEN_LOOKAHEAD_SECONDS, LOOKAHEAD_SECONDS, SCHEDULER_TICK_MS, START_LEAD_SECONDS } from "../transport";
import type { Core } from "./core";
import type { MakeBand } from "./deps";

/** The tempos a piece can be played at. */
export const SLOWEST_RIFF = 40;
export const FASTEST_RIFF = 200;
export const clampRiff = (bpm: number): number => Math.min(FASTEST_RIFF, Math.max(SLOWEST_RIFF, Math.round(bpm)));

/** Beats a position may be short of a beat and still be on it: sums of seconds are never exact. */
export const NEARLY = 1e-6;
const NO_SOUND = "The sounds could not be loaded. Check the connection and press Start again.";
const EVERYONE = { drums: true, bass: true, keys: true, guitars: true } as const;

/** What is played, asked for anew with every look ahead. */
export interface LoopPiece {
  /** How long it is, in beats. */
  beats: number;
  bpm: number;
  /** What sounds the n-th time through, from 0, in the order it starts. */
  notes(n: number): readonly BandNote[];
  /** Over after so many times; on and on when left out. */
  times?: number | undefined;
  /** What the history calls it. */
  title: string;
}

export interface LoopDeps {
  piece(): LoopPiece;
  /** Stops whatever else sounds. */
  quiet(): void;
  /** Counts minutes into the history. */
  log(title: string, minutes: number, bpm: number): void;
  /** A new beat, or a change of whether it plays. */
  changed(): void;
  /** It was played as often as it should be, and is silent now. */
  over?(): void;
}

export interface Loop {
  playing(): "no" | "loading" | "yes";
  problem(): string | null;
  /** Plays from where it stands, after a count of so many beats. */
  start(countIn?: number): Promise<void>;
  pause(): void;
  /** Beats from the start of the first time through; while it counts in, the one it will begin at. */
  beat(): number;
  /** Beats until it begins, while it counts in. */
  counts(): number | null;
  /** Goes to a beat; one that plays goes on from there. */
  seek(beat: number): void;
  /** Changes what is played. One that plays begins it again, with a count of so many beats. */
  change(next: () => void, countIn?: number): void;
  /** The tempo of the piece is about to be another one. What the band has already is played as it was. */
  setTempo(bpm: number, keep: () => void): void;
}

interface Run {
  band: Band;
  /** The audio's time of beat `from`. */
  origin: number;
  from: number;
  /** The beat it was started at: nothing is before that. */
  first: number;
  /** The beat the music begins at; the count is before it. */
  zero: number;
  /** Up to here the notes are with the band. */
  cursor: number;
  timer: unknown;
  unhide: (() => void) | undefined;
  since: number;
}

export function createLoop(core: Core, { piece, quiet, log, changed, over }: LoopDeps): Loop {
  const { deps } = core;
  let run: Run | undefined;
  let make: MakeBand | undefined;
  let stands = 0;
  /** Counts the presses on Start and Pause: what was being loaded for one before the last is let go. */
  let visit = 0;
  let loading = false;
  let problem: string | null = null;
  /** Seconds that sounded and are not in the history yet. */
  let heard = 0;
  let shown = Number.NaN;

  const runtime = (): ReturnType<typeof deps.audio>["runtime"] => deps.audio().runtime;
  const endOf = ({ beats, times }: LoopPiece): number => (times === undefined ? Infinity : beats * times);

  /** The beat that is heard now, also of the count. */
  function heardNow(): number {
    if (run === undefined) return stands;
    const { clock } = runtime();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs);
    return Math.max(run.first, run.from + ((t - run.origin) * piece().bpm) / 60);
  }

  const beatNow = (): number => Math.max(run?.zero ?? 0, heardNow());

  /** Hands the band the notes up to a little ahead of the clock. What a late tick has missed is left out. */
  function plan(): void {
    if (run === undefined) return;
    const now = piece();
    const { clock, isHidden } = runtime();
    const beat = 60 / now.bpm;
    const passed = clock.now() - run.origin;
    const from = Math.max(run.cursor, run.from + (passed - MAX_LATE_SECONDS) / beat);
    const to = Math.min(endOf(now), run.from + (passed + (isHidden() ? HIDDEN_LOOKAHEAD_SECONDS : LOOKAHEAD_SECONDS)) / beat);
    if (to <= from) return;
    const { origin, from: since, zero, band } = run;
    const play = (notes: readonly BandNote[], start: number, first: number): void => {
      const some = notes.filter(({ at }) => start + at >= first - NEARLY && start + at < to - NEARLY);
      if (some.length > 0) band.play(some, origin + (start - since) * beat);
    };
    for (let at = Math.ceil(from - NEARLY); at < zero && at < to; at++) play([{ player: "click", at: 0, accent: (at - zero) % 4 === 0 }], at, from);
    const music = Math.max(from, zero);
    for (let n = Math.max(0, Math.floor(music / now.beats + NEARLY)); n * now.beats < to; n++) play(now.notes(n), n * now.beats, music);
    run.cursor = to;
  }

  /** What sounded goes into the history by whole minutes; the rest waits. */
  function count(): void {
    if (run === undefined) return;
    const now = deps.clock.perfNow() / 1000;
    heard += now - run.since;
    run.since = now;
    const minutes = Math.floor(heard / 60);
    if (minutes === 0) return;
    heard -= minutes * 60;
    const { title, bpm } = piece();
    log(title, minutes, bpm);
  }

  function tick(): void {
    plan();
    count();
    const beat = heardNow();
    if (beat >= endOf(piece()) - NEARLY) {
      halt();
      over?.();
      changed();
      return;
    }
    if (Math.floor(beat + NEARLY) !== shown) {
      shown = Math.floor(beat + NEARLY);
      changed();
    }
  }

  function begin(band: MakeBand, zero: number, countIn: number): void {
    const at = zero - countIn;
    const { clock, setInterval, onVisibilityChange, isHidden } = runtime();
    run = {
      band: band({ bpm: piece().bpm, parts: EVERYONE }),
      origin: clock.now() + START_LEAD_SECONDS,
      from: at,
      first: at,
      zero,
      cursor: at,
      timer: undefined,
      unhide: undefined,
      since: deps.clock.perfNow() / 1000,
    };
    shown = Number.NaN;
    run.timer = setInterval(tick, SCHEDULER_TICK_MS);
    // The timer of a hidden page is slow: as much as it needs until then is planned at once.
    run.unhide = onVisibilityChange?.(() => {
      if (isHidden()) plan();
    });
    plan();
  }

  function halt(): void {
    if (run === undefined) return;
    count();
    stands = beatNow();
    const { band, timer, unhide } = run;
    runtime().clearInterval(timer);
    unhide?.();
    band.end();
    run = undefined;
  }

  return {
    playing: () => (run !== undefined ? "yes" : loading ? "loading" : "no"),
    problem: () => problem,
    beat: beatNow,
    counts() {
      const left = run === undefined ? 0 : run.zero - Math.floor(heardNow() + NEARLY);
      return left > 0 ? left : null;
    },
    async start(countIn = 4) {
      if (run !== undefined || loading) return;
      quiet();
      const asked = ++visit;
      problem = null;
      // Inside the press: the browser wakes the sound for nothing else.
      void deps.audio().resume()?.catch(() => undefined);
      if (make === undefined) {
        loading = true;
        changed();
        try {
          if (deps.band === undefined) throw new Error("no band");
          make = await deps.band();
        } catch (error) {
          console.warn("loop: the sounds could not be loaded", error);
          if (asked === visit) [loading, problem] = [false, NO_SOUND];
          changed();
          return;
        }
        if (asked !== visit) return;
        loading = false;
      }
      begin(make, stands, countIn);
      deps.keepAwake(true);
      changed();
    },
    pause() {
      visit++;
      loading = false;
      const played = run !== undefined;
      halt();
      if (played) deps.keepAwake(false);
      changed();
    },
    seek(beat) {
      const band = run === undefined ? undefined : make;
      halt();
      stands = beat;
      if (band !== undefined) begin(band, beat, 0);
      changed();
    },
    change(next, countIn = 4) {
      const band = run === undefined ? undefined : make;
      halt();
      next();
      stands = 0;
      if (band !== undefined) begin(band, 0, countIn);
      changed();
    },
    setTempo(bpm, keep) {
      if (run !== undefined) {
        run.first = Math.min(run.cursor, Math.max(run.first, heardNow()));
        run.origin += ((run.cursor - run.from) * 60) / piece().bpm;
        run.from = run.cursor;
        run.band.setTempo(bpm);
      }
      keep();
      changed();
    },
  };
}
