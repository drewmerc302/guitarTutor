/**
 * Page-side support for e2e/practice.spec.ts, loaded through the Vite dev
 * server (`import("/test/practice/support/mount.tsx")`): the Practice screen on
 * a fake session in the states that are hard to reach, and on the page's real
 * session under a profiler.
 */
import type { MetronomeVM } from "@gt/contracts";
import { Profiler, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { appSession } from "../../../src/app/session";
import { PracticeScreen } from "../../../src/screens/practice";
import type { View } from "../../../src/screens/practice/PracticeScreen";
import { SessionProvider, type PracticeBeat, type PracticeState, type ScreenSession } from "../../../src/session";
import { fakeSession, type FakeCall } from "../../session/fake";
import { takeOver } from "../../support/takeover";
import { TODAY, span } from "./days";

let root: Root | null = null;
let host: HTMLElement | null = null;
let fake: Awaited<ReturnType<typeof fakeSession>> | null = null;

/** Draws `node` in an `op` panel that is as wide as the window, like the shell's main area. */
function show(node: ReactNode): void {
  takeOver();
  if (root === null || host === null) {
    host = document.createElement("div");
    host.className = "op";
    host.style.padding = "24px";
    host.style.minHeight = "100vh";
    host.style.boxSizing = "border-box";
    document.body.style.margin = "0";
    document.body.replaceChildren(host);
    root = createRoot(host);
  }
  flushSync(() => root?.render(node));
}

/** A fake session's beat: the real facade's `beat` is for a metronome that is not running. */
const still = <T,>(value: T): { get(): T; subscribe(): () => void } => ({ get: () => value, subscribe: () => () => undefined });

function metronomeVM(patch: Partial<MetronomeVM>): MetronomeVM {
  return { bpm: 90, beatsPerBar: 4, subdivision: 1, levels: ["accent", "normal", "normal", "normal"], currentBeat: null, silent: false, trainer: null, ...patch };
}

export type Scenario =
  /** The first visit: stopped, nothing logged. */
  | "first-visit"
  /** Running, the third click of bar 3, a minute and a half in. */
  | "playing"
  /** Trainer, silent bars and timer all on. */
  | "trainer"
  | "exercise"
  /** A pattern the lens cannot make. */
  | "exercise-cannot"
  /** The pattern is sounding, on its third slot. */
  | "strumming"
  | "strumming-unparsed"
  | "strumming-no-chord"
  /** Three-chord rock in G, on its second chord. */
  | "strumming-rock"
  /** The twelve-bar blues in A, on the D7 of bar 5. */
  | "strumming-blues"
  /** The same blues at rest: nothing sounds. */
  | "strumming-blues-quiet"
  /** The minor blues in E, on the C7 of bar 9. */
  | "strumming-minor-blues"
  /** The Andalusian cadence in A minor, on its third chord. */
  | "strumming-andalusian"
  /** A busy log, with long titles. */
  | "log"
  /** Names from a profile file somebody else made: right to left, and 200 characters without a space. */
  | "log-hostile"
  | "log-empty";

const BEST = [
  { id: "a", title: "Autumn Leaves, solo section, the one with the long run in the third chorus and the key change", bestBpm: 112, lastPlayed: "2026-12-20" as const },
  { id: "b", title: "Blues in B", bestBpm: 96, lastPlayed: "2026-12-19" as const },
  { id: "c", title: "Minor pentatonic, box 1", bestBpm: 140, lastPlayed: null },
];

const ENTRIES: PracticeState["history"] = [
  { id: "e1", date: "2026-12-21", title: "A minor pentatonic, box 1", minutes: 12, from: 80, to: 96, byHand: false },
  { id: "e2", date: "2026-12-21", title: "Strumming Em", minutes: 8, from: 72, to: 72, byHand: false },
  { id: "e3", date: "2026-12-20", title: "Songs", minutes: 25, from: null, to: null, byHand: true },
];

/** Hebrew, which runs right to left, and a name of 200 letters that has nowhere to break. */
const HOSTILE_RTL = "\u05e9\u05dc\u05d5\u05dd \u05e2\u05d5\u05dc\u05dd";
const HOSTILE_LONG = "x".repeat(200);

/** The progressions that are strummed, in what key, and the chord and slot that sound (the chord `null` for quiet). */
const PROGRESSIONS: Partial<Record<Scenario, { tonic: "A" | "E" | "G"; mode: "ionian" | "aeolian"; preset: string; chord: number | null; slot: number | null }>> = {
  "strumming-rock": { tonic: "G", mode: "ionian", preset: "three-chord", chord: 1, slot: 2 },
  "strumming-blues": { tonic: "A", mode: "ionian", preset: "twelve-bar-blues", chord: 4, slot: 2 },
  "strumming-blues-quiet": { tonic: "A", mode: "ionian", preset: "twelve-bar-blues", chord: null, slot: null },
  "strumming-minor-blues": { tonic: "E", mode: "aeolian", preset: "minor-blues", chord: 8, slot: 3 },
  "strumming-andalusian": { tonic: "A", mode: "aeolian", preset: "andalusian", chord: 2, slot: 1 },
};

function stateOf(name: Scenario, s: PracticeState): { state: Partial<PracticeState>; beat?: PracticeBeat } {
  const progression = PROGRESSIONS[name];
  if (progression !== undefined) {
    const sounding = progression.chord !== null;
    return {
      state: { playing: sounding ? "strumming" : null, strumming: { ...s.strumming, sounding } },
      beat: { metronome: metronomeVM({}), click: null, bar: 0, elapsedSeconds: 0, strumSlot: progression.slot, strumChord: progression.chord, strumLeft: null, keyIndex: null, tempo: 90 },
    };
  }
  switch (name) {
    case "playing":
      return {
        state: { playing: "click", metronome: { ...s.metronome, running: true } },
        beat: { metronome: metronomeVM({ currentBeat: 3 }), click: 2, bar: 3, elapsedSeconds: 85, strumSlot: null, strumChord: null, strumLeft: null, keyIndex: null, tempo: 90 },
      };
    case "trainer":
      return {
        state: { tempo: 90, playing: "click", metronome: { ...s.metronome, running: true, trainer: { step: 5, everyBars: 4, target: 120 }, silentBars: { play: 3, mute: 1 }, timerSeconds: 600 } },
        beat: { metronome: metronomeVM({ bpm: 100, currentBeat: 1, trainer: { target: 120, nextChangeBar: 9 } }), click: 0, bar: 7, elapsedSeconds: 62, strumSlot: null, strumChord: null, strumLeft: null, keyIndex: null, tempo: 90 },
      };
    case "exercise-cannot":
      return {
        state: {
          drill: { ...s.drill, problem: "This pattern does not fit this view. Try another pattern, or a view with more notes." },
          exercise: {
            ...s.exercise,
            choice: { ...s.exercise.choice, pattern: "diatonic-triads" },
            summary: null,
            preview: null,
            error: "This pattern does not fit this view. Try another pattern, or a view with more notes.",
          },
        },
      };
    case "strumming":
      return { state: { playing: "strumming", strumming: { ...s.strumming, sounding: true } }, beat: { metronome: metronomeVM({}), click: null, bar: 0, elapsedSeconds: 0, strumSlot: 2, strumChord: null, strumLeft: null, keyIndex: null, tempo: 90 } };
    case "strumming-unparsed":
      return { state: { strumming: { ...s.strumming, grid: { ...s.strumming.grid, slots: [] } } } };
    case "strumming-no-chord":
      return { state: { strumming: { ...s.strumming, chord: null, chordName: "C13b9" } } };
    case "log":
      return {
        state: {
          best: BEST,
          history: ENTRIES,
          log: {
            todayMinutes: 25,
            streak: 5,
            bestStreak: 12,
            nextNote: "Bar 12 of Autumn Leaves, slower, and keep the pick close to the strings",
            focus: [
              { focus: "Scales", minutes: 410 },
              { focus: "Songs", minutes: 275 },
              { focus: "Strumming", minutes: 90 },
              { focus: "Improvising over a backing track in the key of E minor, in the second position", minutes: 35 },
            ],
            heatmap: span(TODAY, (ago) => (ago < 5 ? 25 : (ago * 7) % 11 === 0 ? 65 : (ago * 5) % 7 === 0 ? 15 : (ago * 3) % 13 === 0 ? 45 : (ago * 5) % 9 === 0 ? 30 : 0)),
          },
        },
      };
    case "log-hostile":
      return {
        state: {
          best: [{ id: "h", title: HOSTILE_RTL, bestBpm: 100, lastPlayed: "2026-12-20" as const }],
          history: [{ id: "x", date: "2026-12-20" as const, title: HOSTILE_LONG, minutes: 12, from: 60, to: 80, byHand: false }],
          log: {
            todayMinutes: 25,
            streak: 5,
            bestStreak: 12,
            nextNote: HOSTILE_LONG,
            focus: [
              { focus: HOSTILE_RTL, minutes: 20 },
              { focus: HOSTILE_LONG, minutes: 10 },
            ],
            heatmap: span(TODAY, (ago) => (ago < 5 ? 25 : 0)),
          },
        },
      };
    case "log-empty":
      return { state: { best: [], log: { todayMinutes: 0, streak: 0, bestStreak: 0, nextNote: null, focus: [], heatmap: span(TODAY) } } };
    default:
      return { state: {} };
  }
}

/** Which drill is on the page for a scenario, and what its page opens on. */
function kindOf(name: Scenario): "scale" | "strumming" | "click" {
  if (PROGRESSIONS[name] !== undefined || name.startsWith("strumming")) return "strumming";
  return name === "first-visit" || name === "playing" || name === "trainer" ? "click" : "scale";
}

const ON_THE_HISTORY: readonly Scenario[] = ["log", "log-hostile", "log-empty"];

/** Shows Practice on a fake session in 's state. */
export async function mountScenario(name: Scenario): Promise<void> {
  takeOver();
  const live = appSession();
  live.practice.commands.changeDrill(kindOf(name));
  const progression = PROGRESSIONS[name];
  if (progression === undefined) live.practice.commands.setStrumWhat("chord");
  else {
    live.practice.commands.setStrumKey({ letter: progression.tonic, accidental: 0 }, progression.mode);
    live.practice.commands.setStrumWhat("progression");
    live.practice.commands.setStrumProgression(progression.preset);
  }
  const base = await fakeSession({ from: live });
  const { state, beat } = stateOf(name, base.session.practice.getState());
  base.set("practice", state);
  const session: ScreenSession = beat === undefined ? base.session : { ...base.session, practice: { ...base.session.practice, beat: still(beat) } };
  fake = { ...base, session };
  show(
    <SessionProvider session={session}>
      <PracticeScreen opens={ON_THE_HISTORY.includes(name) ? "history" : "drill"} />
    </SessionProvider>,
  );
}

/** What the commands of the fake session have been asked, in order. */
export function calls(): readonly FakeCall[] {
  return fake?.calls ?? [];
}

/** Changes the fake session's state while it is shown. */
export function patch(change: Partial<PracticeState>): void {
  fake?.set("practice", change);
}

// ---------------------------------------------------------------------------
// The real session, profiled
// ---------------------------------------------------------------------------

const commits = { count: 0, ms: 0 };

/** Shows Practice on the page's own session, counting every commit of React below it. */
export function mountLive(opens: View = "drill"): void {
  takeOver();
  commits.count = 0;
  commits.ms = 0;
  show(
    <SessionProvider session={appSession()}>
      <Profiler
        id="practice"
        onRender={(_id, _phase, actual) => {
          commits.count++;
          commits.ms += actual;
        }}
      >
        <PracticeScreen opens={opens} />
      </Profiler>
    </SessionProvider>,
  );
}

export interface Pass {
  /** Frames drawn in the window and the mean number a second. */
  frames: number;
  fps: number;
  /** The longest gap between two frames, ms. */
  longest: number;
  /** Commits of React in the window, and their render time in all, ms. */
  commits: number;
  renderMs: number;
}

/** Watches the page for `ms` and says how it held up. */
export function watch(ms: number): Promise<Pass> {
  const before = { ...commits };
  return new Promise((resolve) => {
    const stamps: number[] = [];
    const tick = (t: number): void => {
      stamps.push(t);
      if (t - (stamps[0] ?? t) < ms) requestAnimationFrame(tick);
      else {
        const gaps = stamps.slice(1).map((s, i) => s - (stamps[i] ?? s));
        resolve({
          frames: stamps.length,
          fps: (1000 * gaps.length) / ((stamps.at(-1) ?? 0) - (stamps[0] ?? 0)),
          longest: Math.max(...gaps),
          commits: commits.count - before.count,
          renderMs: commits.ms - before.ms,
        });
      }
    };
    requestAnimationFrame(tick);
  });
}
