/**
 * The band to play over: its style, the key, the chords and the tempo, where it is in them, and what the neck shows
 * meanwhile. It plans what sounds a little ahead on the clock of the audio, and says where it is by what is heard.
 */

import type { ChordSymbol, Instrument, Key, NoteName } from "@gt/contracts";
import { neckVM } from "@gt/viewmodels";
import { MAX_LATE_SECONDS, visualAudioTime, type Band, type BandNote } from "../audio";
import { HIDDEN_LOOKAHEAD_SECONDS, LOOKAHEAD_SECONDS, SCHEDULER_TICK_MS, START_LEAD_SECONDS } from "../transport";
import type { Core } from "./core";
import type { MakeBand } from "./deps";
import { BALLAD, BALLAD_AGAIN, BEATS_TO_A_BAR, balladRound } from "./jamBallad";
import { FUNK, FUNK_AGAIN, funkRound } from "./jamFunk";
import { ROCK, ROCK_AGAIN, rockRound } from "./jamRock";
import { SHUFFLE, SHUFFLE_AGAIN, shuffleRound } from "./jamShuffle";
import { JAM_FRETS, isMinorKey, jamBoxes, jamPicture, jamProgressions, jamSong } from "./jamSong";
import { FIRST_KEY, readJson, readKey } from "./keys";
import { noteText, rootRow, usualRoot } from "./music";
import { createMemo, createView, type View } from "./store";
import type { JamCommands, JamFacade, JamNeckState, JamPart, JamState, JamStyle } from "./types";
import { pc } from "@gt/theory";

/** The tempos the band can play at. */
export const SLOWEST_JAM = 40;
export const FASTEST_JAM = 200;
interface Style {
  name: string;
  /** The tempo it opens on. */
  tempo: number;
  form: JamState["form"];
  /** The round it goes on from after the last one. */
  again: number;
  /** What the band plays in a round. */
  round(chords: readonly ChordSymbol[], key: Key, round: number): readonly BandNote[];
}
const STYLES: Readonly<Record<JamStyle, Style>> = {
  ballad: { name: "Ballad", tempo: 73, form: BALLAD, again: BALLAD_AGAIN, round: balladRound },
  rock: { name: "Pop rock", tempo: 112, form: ROCK, again: ROCK_AGAIN, round: rockRound },
  shuffle: { name: "Blues shuffle", tempo: 92, form: SHUFFLE, again: SHUFFLE_AGAIN, round: shuffleRound },
  funk: { name: "Funk", tempo: 98, form: FUNK, again: FUNK_AGAIN, round: funkRound },
};
const STYLE_IDS: readonly JamStyle[] = ["ballad", "rock", "shuffle", "funk"];
const STYLE_ROW = STYLE_IDS.map((value) => ({ value, label: STYLES[value].name }));
/** Beats a position may be short of a beat and still be on it: sums of seconds are never exact. */
const NEARLY = 1e-6;
const NO_SOUND = "The band's sounds could not be loaded. Check the connection and press Start again.";

const PARTS: readonly JamPart[] = ["drums", "bass", "keys", "guitars"];

/** What is kept of the page between two visits. */
interface Choice {
  style: JamStyle;
  key: Key;
  progression: string;
  tempo: number;
  parts: Readonly<Record<JamPart, boolean>>;
  show: JamState["show"];
  land: JamState["land"];
  names: JamState["names"];
  box: number;
  boxMoves: boolean;
}

const clampTempo = (bpm: number): number => Math.min(FASTEST_JAM, Math.max(SLOWEST_JAM, Math.round(bpm)));
const keyOf = (tonic: NoteName, minor: boolean): Key => ({ tonic, mode: minor ? "aeolian" : "ionian" });

/** A kept choice, whatever the text is: what makes no sense is as on a first visit. */
function readChoice(text: string | null): Choice {
  const read = readJson(text);
  const had = (typeof read === "object" && read !== null ? read : {}) as Partial<Record<keyof Choice, unknown>>;
  const one = <T extends string>(value: unknown, of: readonly T[]): T => of.find((x) => x === value) ?? (of[0] as T);
  const key = readKey(had.key) ?? FIRST_KEY;
  const parts = (typeof had.parts === "object" && had.parts !== null ? had.parts : {}) as Partial<Record<JamPart, unknown>>;
  const minor = isMinorKey(key);
  const style = one(had.style, STYLE_IDS);
  return {
    style,
    key: keyOf(key.tonic, minor),
    progression: one(had.progression, jamProgressions(style, minor).map((p) => p.value)),
    tempo: typeof had.tempo === "number" && Number.isFinite(had.tempo) ? clampTempo(had.tempo) : STYLES[style].tempo,
    parts: { drums: parts.drums !== false, bass: parts.bass !== false, keys: parts.keys !== false, guitars: parts.guitars !== false },
    show: one(had.show, ["scale", "triads"]),
    land: one(had.land, ["root", "third", "closest"]),
    names: one(had.names, ["notes", "steps"]),
    box: typeof had.box === "number" && Number.isInteger(had.box) && had.box >= 1 && had.box <= 5 ? had.box : 1,
    boxMoves: had.boxMoves === true,
  };
}

/** The band while it plays. All beats are counted from the top, on and on. */
interface Run {
  band: Band;
  /** The audio's time of beat `from`. */
  origin: number;
  from: number;
  /** The beat it was started at: nothing is before that. */
  first: number;
  /** Up to here the notes are with the band. */
  cursor: number;
  timer: unknown;
  unhide: (() => void) | undefined;
  /** When it began to count, for the history. */
  since: number;
}

export type Jam = View<JamState, JamCommands> & JamFacade;

export interface JamDeps {
  /** Stops whatever else sounds. */
  quiet(): void;
  /** Counts minutes into the history. */
  log(title: string, minutes: number, bpm: number): void;
}

export function createJam(core: Core, { quiet, log }: JamDeps): Jam {
  const { deps } = core;
  const memo = createMemo();
  const kept = core.kept("jam");
  let choice = readChoice(kept.read());
  /** Where it stands while it does not play, in beats from the top. */
  let stands = 0;
  let run: Run | undefined;
  let make: MakeBand | undefined;
  /** Counts the presses on Start and Pause: what was being loaded for one before the last is let go. */
  let visit = 0;
  let loading = false;
  let problem: string | null = null;
  /** The round the boxes began to move at. */
  let movesFrom = 0;
  /** Seconds that sounded and are not in the history yet. */
  let heard = 0;
  /** What the state was last made for: a new beat is a new state. */
  let shown = -1;

  const runtime = (): ReturnType<typeof deps.audio>["runtime"] => deps.audio().runtime;
  const song = (): ReturnType<typeof jamSong> => memo("song", [choice.style, choice.key, choice.progression], () => jamSong(choice.style, choice.key, choice.progression));
  /** The round that sounds as the n-th: after the last one it goes on from an earlier one, a ballad without its intro. */
  const roundOf = (n: number): number => {
    const { form, again } = STYLES[choice.style];
    return n < form.length ? n : again + ((n - form.length) % (form.length - again));
  };
  const roundBeats = (): number => song().chords.length * BEATS_TO_A_BAR;
  const title = (): string => `${STYLES[choice.style].name} in ${noteText(choice.key.tonic)} ${isMinorKey(choice.key) ? "minor" : "major"}`;

  /** The beat that is heard now. */
  function beatNow(): number {
    if (run === undefined) return stands;
    const { clock } = runtime();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), core.settings().latencyMs);
    return Math.max(run.first, run.from + ((t - run.origin) * choice.tempo) / 60);
  }

  const notesOf = (round: number): readonly BandNote[] => {
    const { chords, key } = song();
    return memo(`round ${String(round)}`, [chords, key], () => STYLES[choice.style].round(chords.map((c) => c.symbol), key, round));
  };

  /** Hands the band the notes up to a little ahead of the clock. What a late tick has missed is left out. */
  function plan(): void {
    if (run === undefined) return;
    const { clock, isHidden } = runtime();
    const beat = 60 / choice.tempo;
    const passed = clock.now() - run.origin;
    const from = Math.max(run.cursor, run.from + (passed - MAX_LATE_SECONDS) / beat);
    const to = run.from + (passed + (isHidden() ? HIDDEN_LOOKAHEAD_SECONDS : LOOKAHEAD_SECONDS)) / beat;
    if (to <= from) return;
    const long = roundBeats();
    for (let n = Math.floor(from / long); n * long < to; n++) {
      const notes = notesOf(roundOf(n)).filter(({ at }) => n * long + at >= from - NEARLY && n * long + at < to - NEARLY);
      if (notes.length > 0) run.band.play(notes, run.origin + (n * long - run.from) * beat);
    }
    run.cursor = to;
  }

  function tick(): void {
    plan();
    count();
    const beat = Math.floor(beatNow() + NEARLY);
    if (beat !== shown) view.refresh();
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
    log(title(), minutes, choice.tempo);
  }

  function begin(band: MakeBand): void {
    const { clock, setInterval, onVisibilityChange, isHidden } = runtime();
    run = {
      band: band({ bpm: choice.tempo, parts: choice.parts }),
      origin: clock.now() + START_LEAD_SECONDS,
      from: stands,
      first: stands,
      cursor: stands,
      timer: undefined,
      unhide: undefined,
      since: deps.clock.perfNow() / 1000,
    };
    run.timer = setInterval(tick, SCHEDULER_TICK_MS);
    // The timer of a hidden page is slow: as much as it needs until then is planned at once.
    run.unhide = onVisibilityChange?.(() => {
      if (isHidden()) plan();
    });
    plan();
  }

  /** Stops the band where it is. */
  function halt(): void {
    if (run === undefined) return;
    count();
    stands = wrapped(beatNow());
    const { band, timer, unhide } = run;
    runtime().clearInterval(timer);
    unhide?.();
    band.end();
    run = undefined;
  }

  /** The same place in the first time through: that is how the rounds are numbered. */
  function wrapped(beat: number): number {
    const long = roundBeats();
    const n = Math.floor(beat / long + NEARLY);
    return Math.max(0, roundOf(n) * long + beat - n * long);
  }

  /** Changes what is played or where; a band that plays goes on from there. */
  function over(change: () => void): void {
    const band = run === undefined ? undefined : make;
    halt();
    change();
    if (band !== undefined) begin(band);
    view.refresh();
  }

  function keep(next: Partial<Choice>): void {
    choice = { ...choice, ...next };
    kept.write(JSON.stringify(choice));
  }

  /** The same for new chords: on from the same bar of the same round, as far as there is one. */
  function resing(next: Partial<Choice>): void {
    over(() => {
      const long = roundBeats();
      const round = Math.floor(stands / long + NEARLY);
      const bar = Math.floor((stands - round * long) / BEATS_TO_A_BAR + NEARLY);
      keep(next);
      stands = round * roundBeats() + Math.min(bar, song().chords.length - 1) * BEATS_TO_A_BAR;
    });
  }

  function stop(): void {
    visit++;
    loading = false;
    const played = run !== undefined;
    halt();
    if (played) deps.keepAwake(false);
    view.refresh();
  }

  const commands: JamCommands = {
    async start() {
      if (run !== undefined || loading) return;
      quiet();
      const asked = ++visit;
      problem = null;
      // Inside the press: the browser wakes the sound for nothing else.
      void deps.audio().resume()?.catch(() => undefined);
      if (make === undefined) {
        loading = true;
        view.refresh();
        try {
          if (deps.band === undefined) throw new Error("no band");
          make = await deps.band();
        } catch (error) {
          console.warn("jam: the band could not be loaded", error);
          if (asked === visit) [loading, problem] = [false, NO_SOUND];
          view.refresh();
          return;
        }
        if (asked !== visit) return;
        loading = false;
      }
      begin(make);
      deps.keepAwake(true);
      view.refresh();
    },
    pause: stop,
    backToStart() {
      movesFrom = 0;
      over(() => void (stands = 0));
    },
    setStyle(style) {
      if (style === choice.style || !STYLE_IDS.includes(style)) return;
      movesFrom = 0;
      over(() => {
        stands = 0;
        keep({ style, tempo: STYLES[style].tempo, progression: jamProgressions(style, isMinorKey(choice.key))[0]?.value ?? "" });
      });
    },
    setKey(tonic, minor) {
      const was = isMinorKey(choice.key);
      // From minor to major the key stays on its note, by the name it has there.
      const key = keyOf(was === minor ? tonic : usualRoot(pc(tonic), minor).note, minor);
      resing({ key, ...(was === minor ? {} : { progression: jamProgressions(choice.style, minor)[0]?.value ?? "" }) });
    },
    setProgression(id) {
      if (jamProgressions(choice.style, isMinorKey(choice.key)).some((p) => p.value === id)) resing({ progression: id });
    },
    setTempo(bpm) {
      const tempo = clampTempo(bpm);
      if (!Number.isFinite(tempo) || tempo === choice.tempo) return;
      if (run !== undefined) {
        // What the band has already is played as it was: the new tempo begins right after it.
        run.origin += ((run.cursor - run.from) * 60) / choice.tempo;
        run.from = run.cursor;
        run.first = Math.min(run.cursor, Math.max(run.first, beatNow()));
        run.band.setTempo(tempo);
      }
      keep({ tempo });
      view.refresh();
    },
    setPart(part, on) {
      keep({ parts: { ...choice.parts, [part]: on } });
      run?.band.setPart(part, on);
      view.refresh();
    },
    toChord(index) {
      if (!Number.isInteger(index) || index < 0 || index >= song().chords.length) return;
      over(() => void (stands = Math.floor(stands / roundBeats() + NEARLY) * roundBeats() + index * BEATS_TO_A_BAR));
    },
    toRound(index) {
      if (!Number.isInteger(index) || index < 0 || index >= STYLES[choice.style].form.length) return;
      over(() => void (stands = index * roundBeats()));
    },
    setShow(show) {
      keep({ show });
      view.refresh();
    },
    setLand(land) {
      keep({ land });
      view.refresh();
    },
    setNames(names) {
      keep({ names });
      view.refresh();
    },
    setBox(box) {
      if (!Number.isInteger(box) || box < 1 || box > 5) return;
      keep({ box, boxMoves: false });
      view.refresh();
    },
    setBoxMoves(on) {
      // It moves on from the box that is shown, and stops at it.
      keep({ box: view.getState().box || 1, boxMoves: on });
      movesFrom = Math.floor(beatNow() / roundBeats() + NEARLY);
      view.refresh();
    },
  };

  /** What the neck shows over a chord, and the words for it. */
  function neckOf(inst: Instrument, box: number, at: number, goal: number | null): JamNeckState | null {
    const { handedness } = core.settings();
    const { show, land, names } = choice;
    const now = song();
    const boxes = memo("boxes", [inst, now], () => jamBoxes(inst, now));
    return memo("neck", [inst, handedness, now, show, land, names, box, at, goal], () => {
      const area = boxes[box - 1];
      const chord = now.chords[at];
      if (area === undefined || chord === undefined) return null;
      const next = goal === null ? null : (now.chords[goal] ?? null);
      const picture = jamPicture(inst, now, area, chord, next, { show, land, names });
      const places = picture.goals.map((g) => `string ${String(g.string)}, fret ${String(g.fret)}`).join("; ");
      return {
        neck: memo("whole neck", [inst, handedness], () => neckVM({ instrument: inst, viewport: { loFret: 0, hiFret: Math.min(JAM_FRETS, inst.frets) }, orientation: "horizontal", handedness })),
        from: area.from,
        to: area.to,
        ...picture,
        words: `${chord.name}: ${chord.tones.map((t) => t.name).join(", ")}.${next === null || places === "" ? "" : ` Land on ${next.name} at ${places}.`}`,
      };
    });
  }

  function build(): JamState {
    const beat = beatNow();
    shown = Math.floor(beat + NEARLY);
    const now = song();
    const { tonic } = choice.key;
    const minor = isMinorKey(choice.key);
    const long = roundBeats();
    const passed = Math.floor(shown / long);
    const inRound = shown - passed * long;
    const chord = Math.floor(inRound / BEATS_TO_A_BAR);
    const inBar = inRound % BEATS_TO_A_BAR;
    const count = now.chords.length;
    // Two bars of a chord are one change.
    let bars = 1;
    while (bars < count && now.chords[(chord + bars) % count]?.name === now.chords[chord]?.name) bars++;
    const goal = (chord + bars) % count;
    const inst = core.instrument();
    const boxes = memo("boxes", [inst, now], () => jamBoxes(inst, now)).length;
    const box = boxes === 0 ? 0 : choice.boxMoves ? ((choice.box - 1 + Math.max(0, passed - movesFrom)) % boxes) + 1 : Math.min(choice.box, boxes);
    const neck = neckOf(inst, box, chord, bars === 1 ? goal : null);
    const sings = now.chords[chord];
    const label = `${noteText(tonic)} ${minor ? "minor" : "major"}`;
    return {
      playing: run !== undefined ? "yes" : loading ? "loading" : "no",
      problem,
      style: choice.style,
      styles: STYLE_ROW,
      title: title(),
      tonic,
      minor,
      tonics: memo("tonics", [tonic, minor], () => rootRow(tonic, minor)),
      keyLabel: label,
      progressions: memo("progressions", [choice.style, minor], () => jamProgressions(choice.style, minor)),
      progression: choice.progression,
      tempo: choice.tempo,
      parts: choice.parts,
      chords: memo("chords", [now], () => now.chords.map(({ name, numeral, tones }) => ({ name, numeral, notes: tones.map((t) => t.name).join(" ") }))),
      form: STYLES[choice.style].form,
      at: memo("at", [roundOf(passed), chord, inBar], () => ({ round: roundOf(passed), chord, beat: inBar })),
      next: memo("next", [goal, bars, inBar], () => ({ chord: goal, beats: bars * BEATS_TO_A_BAR - inBar })),
      show: choice.show,
      land: choice.land,
      names: choice.names,
      box,
      boxes,
      boxMoves: choice.boxMoves,
      heading:
        choice.show === "triads" && sings !== undefined
          ? `${sings.name}: ${sings.tones.slice(0, 3).map((t) => t.name).join(" ")}, strings 1 to 3`
          : neck === null
            ? now.scale.name
            : `${now.scale.name}, box ${String(box)}, frets ${String(neck.from)} to ${String(neck.to)}`,
      neck,
    };
  }

  const view = createView(build, commands);
  core.onChange(view.refresh);

  return {
    ...view,
    now() {
      const beat = beatNow();
      const long = roundBeats();
      const inRound = beat - Math.floor(beat / long + NEARLY) * long;
      const { next, at } = view.getState();
      // The state is a beat old at most: what is left is counted from the beat it was made for.
      const madeFor = at.chord * BEATS_TO_A_BAR + at.beat;
      const since = (((inRound - madeFor) % long) + long) % long;
      return { round: Math.max(0, inRound), left: Math.max(0, next.beats - (since > long / 2 ? 0 : since)) };
    },
  };
}

export const JAM_PARTS = PARTS;
