/** The Technique page: one exercise, with the fastest it was clean kept, a bend that is listened to, and one of each kind in a row. */

import type { BandNote } from "../audio";
import type { Core } from "./core";
import type { MicrophoneHost } from "./deps";
import { EXERCISES, exerciseById, rowOf, ROWS, type Exercise } from "./exerciseBook";
import { BEATS_TO_A_BAR } from "./jamBallad";
import { readJson } from "./keys";
import { clampRiff, createLoop, NEARLY, type LoopPiece } from "./loop";
import { midiLetter } from "./music";
import { bendOf, fretsOf, guitarFor, layOut, leadOf, riffNeck, riffTab, soundingAt, type RiffNote } from "./riff";
import { createMemo, createView, type View } from "./store";
import type { BendSays, ExerciseKind, TechniqueCommands, TechniqueFacade, TechniquePage, TechniqueState, TunerState } from "./types";

/** The frets the hand can start at: the ones with a dot, and the first. */
const FRETS = [1, 3, 5, 7, 9] as const;
const FIRST_FRET = 5;
const LENGTHS = [5, 10, 15] as const;
/** How much faster it goes on after a clean time, and how much slower after a messy one. */
const FASTER = 4;
const SLOWER = 8;
/** Beats that are counted before an exercise, and before the next of a row: time to move the hand and read its name. */
const COUNT_IN = 4;
const BETWEEN = 8;
/** Waves to a beat of the slow vibrato. */
const WAVES = 2;
/** Milliseconds between two looks at what the microphone hears. */
const EVERY_MS = 40;
/** A bend is judged from this part of its note on, and a string that is not bent at all is left out of it. */
const JUDGED_FROM = 0.45;
/** Half steps a bend may be off and still be right: about what a player hears as in tune. */
const RIGHT = 0.25;
/** Looks that are needed before anything is said. */
const ENOUGH = 4;
/** What is further off than this is another note, or the click. */
const NEAR = 1.6;

const KINDS: readonly ExerciseKind[] = ["Warm-up", "Picking", "Hammer-ons and pull-offs", "Slides and vibrato", "Bends"];

interface Choice {
  page: TechniquePage;
  exercise: string;
  fret: number;
  names: TechniqueState["names"];
  /** The tempo of each exercise that was played at another than its first, and the fastest it was clean. */
  speeds: Readonly<Record<string, { bpm: number; best: number | null }>>;
  minutes: number;
  /** Which exercises are in the row. */
  row: number;
}

function readChoice(text: string | null): Choice {
  const read = readJson(text);
  const had = (typeof read === "object" && read !== null ? read : {}) as Partial<Record<keyof Choice, unknown>>;
  const speeds = typeof had.speeds === "object" && had.speeds !== null ? Object.entries(had.speeds as Record<string, { bpm?: unknown; best?: unknown } | null>) : [];
  return {
    page: had.page === "row" ? "row" : "one",
    exercise: (exerciseById(had.exercise) ?? (EXERCISES[0] as Exercise)).id,
    fret: FRETS.find((f) => f === had.fret) ?? FIRST_FRET,
    names: had.names === "notes" ? "notes" : "fingers",
    speeds: Object.fromEntries(
      speeds.flatMap(([id, speed]) => {
        const [bpm, best] = [speed?.bpm, speed?.best];
        if (exerciseById(id) === undefined || typeof bpm !== "number" || !Number.isFinite(bpm)) return [];
        return [[id, { bpm: clampRiff(bpm), best: typeof best === "number" && Number.isFinite(best) ? clampRiff(best) : null }]];
      }),
    ),
    minutes: LENGTHS.find((m) => m === had.minutes) ?? 10,
    row: typeof had.row === "number" && Number.isInteger(had.row) && had.row >= 0 ? had.row % ROWS : 0,
  };
}

export type Technique = View<TechniqueState, TechniqueCommands> & TechniqueFacade;

export interface TechniqueDeps {
  quiet(): void;
  log(title: string, minutes: number, bpm: number): void;
}

export function createTechnique(core: Core, { quiet, log }: TechniqueDeps): Technique {
  const { deps } = core;
  const memo = createMemo();
  const kept = core.kept("technique");
  let choice = readChoice(kept.read());
  /** Where the row is: the exercise, and whether all of it was played. */
  let at = 0;
  let done = false;
  /** A tempo that was chosen in a row is for this time: the clean one stays what it is. */
  let forNow: Readonly<Record<string, number>> = {};
  /** The exercise is played at least so often: one that is being played goes on to its end. */
  let least = 1;
  /** What the microphone is doing, and the visit it was asked in. */
  let mic: TunerState["mic"] = "off";
  let open: MicrophoneHost | undefined;
  let visit = 0;
  let looks: unknown;
  /** The bend that is heard: its note by the number of the time through and its beat, what was heard of it, and what is said of the last one. */
  let bending: { id: string; heard: number[] } | undefined;
  let bent: number | null = null;
  let says: BendSays | null = null;

  const keep = (next: Partial<Choice>): void => {
    choice = { ...choice, ...next };
    kept.write(JSON.stringify(choice));
  };
  const inRow = (): boolean => choice.page === "row";
  const row = (): readonly Exercise[] => memo("exercises", [choice.row], () => rowOf(choice.row));
  const exercise = (): Exercise => (inRow() ? row()[at] : undefined) ?? exerciseById(choice.exercise) ?? (EXERCISES[0] as Exercise);
  const speedOf = (e: Exercise): { bpm: number; best: number | null } => choice.speeds[e.id] ?? { bpm: e.bpm, best: null };
  /** In a row each is played at the fastest it was clean. */
  const tempoOf = (e: Exercise): number => (inRow() ? (forNow[e.id] ?? speedOf(e).best ?? speedOf(e).bpm) : speedOf(e).bpm);
  const guitar = (): ReturnType<typeof guitarFor> => memo("guitar", [core.instrument()], () => guitarFor(core.instrument()));
  const notesOf = (e: Exercise): readonly RiffNote[] => memo("notes", [e, guitar().guitar, choice.fret], () => layOut(guitar().guitar, e.notes, (string, fret) => ({ string, fret: fret + choice.fret })));
  const bends = (e: Exercise): boolean => e.kind === "Bends";
  /** How often an exercise is played in a row: for its part of the time, and always to its end. */
  const timesOf = (e: Exercise): number => Math.max(e === exercise() ? least : 1, Math.round(((choice.minutes * 60) / row().length) * (tempoOf(e) / 60) / (e.bars * BEATS_TO_A_BAR)));

  function piece(): LoopPiece {
    const e = exercise();
    const notes = notesOf(e);
    // The guitar plays the note to bend to, and while the player is listened to it leaves the bend to them.
    const listens = mic === "on";
    const beats = e.bars * BEATS_TO_A_BAR;
    const bpm = tempoOf(e);
    const all = memo("sounds", [notes, listens, bpm], () => {
      const click: BandNote[] = Array.from({ length: beats }, (_, beat) => ({ player: "click", at: beat, accent: beat % BEATS_TO_A_BAR === 0, level: 0.8 }));
      const played = listens && bends(e) ? notes.filter((n) => bendOf(n.how) === 0) : notes;
      const lead = played.map((n): BandNote => leadOf(n, { clean: true, shake: (WAVES * bpm) / 60, level: 0.62 }));
      return [...click, ...lead].sort((a, b) => a.at - b.at);
    });
    return { beats, bpm, notes: () => all, title: e.name, ...(inRow() ? { times: timesOf(e) } : {}) };
  }

  const loop = createLoop(core, {
    piece,
    quiet,
    log,
    changed: () => view.refresh(),
    over() {
      least = 1;
      if (at + 1 < row().length) {
        loop.change(() => void at++);
        void loop.start(BETWEEN);
        return;
      }
      loop.change(() => {
        at = 0;
        done = true;
      });
      loop.pause();
      deps.keepAwake(false);
    },
  });
  const plays = (): boolean => loop.playing() === "yes";
  const within = (): { beat: number; n: number } => {
    const { beats } = piece();
    const beat = Math.max(0, loop.beat());
    const n = Math.floor(beat / beats + NEARLY);
    return { beat: Math.max(0, beat - n * beats), n };
  };

  /** Listens for the bend that is being played, and says how it was when it is over. */
  function look(): void {
    looks = deps.setTimeout(look, EVERY_MS);
    const e = exercise();
    const { beat, n } = within();
    const note = plays() && loop.counts() === null && bends(e) ? notesOf(e).find((x) => bendOf(x.how) > 0 && beat >= x.at && beat < x.at + x.beats) : undefined;
    const id = note === undefined ? undefined : `${String(n)} ${String(note.at)}`;
    if (bending !== undefined && bending.id !== id) {
      const { heard } = bending;
      bending = undefined;
      bent = null;
      if (heard.length >= ENOUGH) {
        const middle = [...heard].sort((a, b) => a - b)[Math.floor(heard.length / 2)] ?? 0;
        says = Math.abs(middle) <= RIGHT ? "right" : middle < 0 ? "low" : "high";
      }
      view.refresh();
    }
    if (note === undefined || id === undefined) return;
    bending ??= { id, heard: [] };
    const hertz = open?.hear() ?? null;
    if (hertz === null) return;
    const steps = bendOf(note.how);
    const up = 69 + 12 * Math.log2(hertz / 440) - note.midi;
    // A high string can be heard an octave off: the one that is nearest to the bend is meant.
    const near = up - 12 * Math.round((up - steps / 2) / 12);
    if (near < -NEAR || near > steps + NEAR) return;
    bent = Math.max(-0.5, near);
    if (beat >= note.at + note.beats * JUDGED_FROM) bending.heard.push(near - steps);
  }

  function deaf(): void {
    visit++;
    deps.clearTimeout(looks);
    open?.close();
    open = undefined;
    [mic, bending, bent, says] = ["off", undefined, null, null];
  }

  /** Another speed for the exercise that is shown. */
  function setSpeed(bpm: number, best: number | null): void {
    const { id } = exercise();
    const next = clampRiff(bpm);
    loop.setTempo(next, () => keep({ speeds: { ...choice.speeds, [id]: { bpm: next, best } } }));
  }
  /** Shows something else from its start; one that plays counts in again. */
  const turnTo = (next: () => void): void => {
    done = false;
    says = null;
    least = 1;
    loop.change(next, COUNT_IN);
  };

  const commands: TechniqueCommands = {
    async start() {
      done = false;
      if (loop.playing() === "no") loop.seek(0);
      await loop.start(COUNT_IN);
    },
    pause: loop.pause,
    setPage(page) {
      if (page === choice.page) return;
      loop.pause();
      turnTo(() => {
        at = 0;
        forNow = {};
        keep({ page });
      });
    },
    setExercise(id) {
      if (exerciseById(id) === undefined) return;
      if (inRow()) {
        const index = row().findIndex((e) => e.id === id);
        if (index >= 0) turnTo(() => void (at = index));
      } else if (id !== choice.exercise) turnTo(() => keep({ exercise: id }));
      if (!bends(exercise())) deaf();
      view.refresh();
    },
    setFret(fret) {
      if (fret !== choice.fret && FRETS.some((f) => f === fret)) turnTo(() => keep({ fret }));
    },
    setNames(names) {
      keep({ names });
      view.refresh();
    },
    setTempo(bpm) {
      const e = exercise();
      if (!Number.isFinite(bpm) || clampRiff(bpm) === tempoOf(e)) return;
      if (!inRow()) {
        setSpeed(bpm, speedOf(e).best);
        return;
      }
      const next = clampRiff(bpm);
      const played = plays() ? within().n + 1 : 1;
      loop.setTempo(next, () => void ([forNow, least] = [{ ...forNow, [e.id]: next }, played]));
    },
    clean() {
      const { bpm, best } = speedOf(exercise());
      setSpeed(bpm + FASTER, Math.max(best ?? 0, bpm));
    },
    messy() {
      const { bpm, best } = speedOf(exercise());
      setSpeed(bpm - SLOWER, best);
    },
    setMinutes(minutes) {
      if (LENGTHS.some((m) => m === minutes) && minutes !== choice.minutes) turnTo(() => keep({ minutes }));
    },
    swap() {
      turnTo(() => {
        at = 0;
        keep({ row: (choice.row + 1) % ROWS });
      });
    },
    async listen() {
      if (mic === "asking" || mic === "on") return;
      const asked = ++visit;
      mic = "asking";
      view.refresh();
      const answer = deps.microphone === undefined ? "none" : await deps.microphone();
      if (asked !== visit) {
        if (typeof answer !== "string") answer.close();
        return;
      }
      if (typeof answer === "string") mic = answer;
      else {
        mic = "on";
        open = answer;
        look();
      }
      view.refresh();
    },
    deaf() {
      deaf();
      view.refresh();
    },
  };

  function build(): TechniqueState {
    const e = exercise();
    const notes = notesOf(e);
    const { guitar: inst, own } = guitar();
    const { handedness } = core.settings();
    const { names, fret } = choice;
    const beat = plays() ? Math.floor(loop.beat() + NEARLY) : 0;
    const count = loop.counts();
    const neck = memo("neck", [notes, names, handedness, inst], () => {
      const played = fretsOf(notes);
      return riffNeck(inst, notes, {
        handedness,
        from: Math.min(fret, played.from),
        to: Math.max(fret + 3, played.to),
        markOf: ({ string, fret: on, midi, finger }) => ({ string, fret: on, ...(names === "fingers" ? { is: finger, label: String(finger) } : { is: "note" as const, label: midiLetter(midi) }) }),
        words: `${e.name}: ${notes.map((n) => `string ${String(n.string)}, fret ${String(n.fret)}`).join("; ")}.`,
      });
    });
    const secondsOf = (x: Exercise): number => (timesOf(x) * x.bars * BEATS_TO_A_BAR * 60) / tempoOf(x);
    const { bpm, best } = speedOf(e);
    const inOrder = row();
    const length = inRow() ? secondsOf(e) : 0;
    const left = Math.max(0, Math.round(length - (beat * 60) / tempoOf(e)));
    const after = inRow() ? inOrder.slice(at + 1).reduce((sum, x) => sum + secondsOf(x), 0) : 0;
    const steps = bendOf(notes.find((n) => bendOf(n.how) > 0 && n.at + n.beats > within().beat)?.how ?? null);
    return {
      playing: loop.playing(),
      problem: loop.problem(),
      page: choice.page,
      title: e.name,
      kinds: memo("kinds", [e.id, choice.speeds], () => KINDS.map((kind) => ({ kind, exercises: EXERCISES.filter((x) => x.kind === kind).map((x) => ({ id: x.id, name: x.name, best: speedOf(x).best, on: x === e })) }))),
      exercise: memo("exercise", [e], () => ({ id: e.id, name: e.name, kind: e.kind, why: e.why })),
      fret,
      frets: FRETS,
      names,
      tempo: inRow() ? tempoOf(e) : bpm,
      best,
      goal: e.goal,
      count,
      heading: `${e.name}, frets ${String(neck.from)} to ${String(neck.to)}`,
      neck,
      tab: memo("tab", [notes], () => riffTab(notes, 6, e.bars)),
      strokes: memo("strokes", [e], () =>
        e.strokes !== true ? null : e.notes.map(([start], i) => ({ x: start / (e.bars * BEATS_TO_A_BAR), down: i % 2 === 0 })),
      ),
      bend: memo("bend", [bends(e), mic, steps, says], () => (bends(e) ? { mic, steps: steps === 1 ? 1 : 2, says } : null)),
      row: memo("row", [choice.minutes, inOrder, choice.speeds, forNow, at, inRow(), left, done], () => ({
        minutes: choice.minutes,
        lengths: LENGTHS,
        items: inOrder.map((x, i) => ({ id: x.id, name: x.name, kind: x.kind, tempo: forNow[x.id] ?? speedOf(x).best ?? speedOf(x).bpm, on: i === at && !done, done: done || i < at })),
        left,
        total: Math.round(left + after),
        done,
      })),
      otherGuitar: !own,
    };
  }

  const view = createView(build, commands);
  core.onChange(view.refresh);

  return {
    ...view,
    now() {
      const notes = notesOf(exercise());
      const { places } = view.getState().neck;
      if (!plays() || loop.counts() !== null) return { x: 0, now: [], next: soundingAt(notes, places, -1, false).next };
      const { beat } = within();
      return { x: beat / piece().beats, ...soundingAt(notes, places, beat, true) };
    },
    bent: () => bent,
  };
}
