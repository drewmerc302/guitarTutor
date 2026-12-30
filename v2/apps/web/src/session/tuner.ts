/** The tuner: which string is heard, how far it is off, and how each should sound. */

import type { Instrument, StringNumber } from "@gt/contracts";
import type { Core } from "./core";
import { instrumentOf } from "./core";
import type { MicrophoneHost } from "./deps";
import { midiLetter } from "./music";
import { silence, sound } from "./sound";
import { createMemo, createView, type View } from "./store";
import type { TunerCommands, TunerState } from "./types";

/** Milliseconds between two looks at what the microphone hears. */
const EVERY_MS = 60;
/** How many of them are weighed together, so that the needle does not jump, and how many a new string needs before it is believed. */
const WEIGHED = 7;
const BELIEVED = 3;
/** Cents a string may be off and still be in tune: less than most people hear. */
const IN_TUNE = 5;
/** Cents off from which a string that was in tune has to be tuned again. */
const OUT_OF_TUNE = 12;
/** How long the needle stays after the string has died away. */
const HOLD_MS = 1500;
/** How long the microphone does not count after a tone has stopped: it would hear the end of it in the room. */
const DEAF_MS = 400;
/** A tone is plucked again while it still rings, so that it goes on without a gap. */
const AGAIN_MS = 1500;
const RING_SECONDS = 2;

export type Tuner = View<TunerState, TunerCommands>;

const hertz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);
const middleOf = (list: readonly number[]): number => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** `quiet` stops whatever else sounds: the tuner needs to hear the guitar alone. */
export function createTuner(core: Core, quiet: () => void): Tuner {
  const { deps } = core;
  const memo = createMemo();
  let mic: TunerState["mic"] = "off";
  let open: MicrophoneHost | undefined;
  /** Counts the times it was opened and closed: an answer to a question asked before that is let go. */
  let visit = 0;
  let timer: unknown;
  let at: number | null = null;
  let heard: number[] = [];
  let cents: number | null = null;
  let heardAt = 0;
  let deafUntil = 0;
  let tuned: readonly number[] = [];
  let played = false;
  let sounding: StringNumber | null = null;
  let again: unknown;

  /** The strings without the capo: it goes on after tuning. */
  const instrument = (): Instrument => {
    const own = core.instrument();
    return instrumentOf(own.tuning, 0) ?? own;
  };

  function look(): void {
    timer = deps.setTimeout(look, EVERY_MS);
    const now = deps.clock.perfNow();
    const pitch = sounding !== null || now < deafUntil ? null : (open?.hear() ?? null);
    if (pitch === null) {
      if (cents !== null && now - heardAt > HOLD_MS) {
        cents = null;
        heard = [];
        view.refresh();
      }
      return;
    }
    const off = instrument().tuning.map((midi) => 1200 * Math.log2(pitch / hertz(midi)));
    const nearest = off.reduce((best, x, i) => (Math.abs(x) < Math.abs(off[best] ?? Infinity) ? i : best), 0);
    if (nearest + 1 !== at) {
      at = nearest + 1;
      heard = [];
      cents = null;
    }
    heard = [...heard, off[nearest] ?? 0].slice(-WEIGHED);
    heardAt = now;
    if (heard.length < BELIEVED) return;
    cents = Math.round(middleOf(heard));
    const string = at;
    if (heard.length === WEIGHED) {
      if (Math.abs(cents) <= IN_TUNE && !tuned.includes(string)) tuned = [...tuned, string];
      if (Math.abs(cents) > OUT_OF_TUNE && tuned.includes(string)) tuned = tuned.filter((s) => s !== string);
    }
    view.refresh();
  }

  /** Ends the tone that sounds. */
  function hush(): void {
    deps.clearTimeout(again);
    if (played) silence(deps);
    played = false;
    if (sounding !== null) {
      at = null;
      deafUntil = deps.clock.perfNow() + DEAF_MS;
    }
    sounding = null;
  }

  function repeat(string: StringNumber): void {
    sound(deps, instrument(), [[{ string, fret: 0 }]], 0, false, RING_SECONDS);
    again = deps.setTimeout(() => repeat(string), AGAIN_MS);
  }

  function close(): void {
    visit++;
    deps.clearTimeout(timer);
    open?.close();
    open = undefined;
    hush();
    [mic, at, cents, heard, tuned, deafUntil] = ["off", null, null, [], [], 0];
    view.refresh();
  }

  const commands: TunerCommands = {
    async listen() {
      if (mic === "asking" || mic === "on") return;
      quiet();
      hush();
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
        hush();
        mic = "on";
        open = answer;
        look();
      }
      view.refresh();
    },
    stop: close,
    play(string) {
      const same = sounding === string;
      hush();
      if (same) {
        view.refresh();
        return;
      }
      quiet();
      played = true;
      at = string;
      heard = [];
      cents = null;
      sounding = string;
      repeat(string);
      view.refresh();
    },
  };

  const view: Tuner = createView((): TunerState => {
    const { tuning } = instrument();
    return {
      mic,
      strings: memo("strings", [tuning, tuned], () => tuning.map((midi, i) => ({ string: i + 1, note: midiLetter(midi), tuned: tuned.includes(i + 1) })).reverse()),
      sounding,
      at,
      cents,
      says: cents === null ? null : Math.abs(cents) <= IN_TUNE ? "in" : cents < 0 ? "low" : "high",
    };
  }, commands);
  core.onChange(view.refresh);
  return view;
}

