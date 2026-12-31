/**
 * The metronome on the audio clock. It plans its clicks through the same
 * look-ahead scheduler as the player and reads its place off the scheduler's
 * tick, so it needs no frame loop of its own.
 */

import type { BackingPlan, Click, MetronomeConfig } from "@gt/contracts";
import { clicks, trainerTempo } from "@gt/generators";
import { visualAudioTime, type Mix } from "../audio";
import { START_LEAD_SECONDS, createScheduler, type RuntimeDeps } from "../transport";

/** Where the metronome is, as heard. */
export interface MetronomePlace {
  click: Click | null;
  bar: number;
  elapsedSeconds: number;
}

/** Drums that play the bars of the metronome, a round of them, and whether its clicks sound too. */
export interface MetronomeDrums {
  readonly round: BackingPlan;
  readonly mix: Mix;
  readonly click: boolean;
}

export interface Metronome {
  readonly running: boolean;
  /** The bar it is in, from 1, and once it has stopped the bar it stopped in. */
  readonly bar: number;
  start(cfg: MetronomeConfig, drums?: MetronomeDrums): void;
  /** Changes a running metronome without losing the bar and beat. */
  update(cfg: MetronomeConfig, drums?: MetronomeDrums): void;
  stop(): void;
  place(): MetronomePlace;
  dispose(): void;
}

export interface MetronomeDeps {
  audio(): RuntimeDeps;
  latencyMs(): number;
  /** After every scheduler tick, and when the timer has stopped it. */
  onTick(): void;
}

/** Start of a bar, or Infinity when the timer ends before it. */
function barStart(cfg: MetronomeConfig, bar: number): number {
  const first = clicks(cfg, bar, bar).next();
  return first.done === true ? Number.POSITIVE_INFINITY : first.value.time;
}

export function createMetronome(deps: MetronomeDeps): Metronome {
  let cfg: MetronomeConfig | undefined;
  let drums: MetronomeDrums | undefined;
  let scheduler: ReturnType<typeof createScheduler> | undefined;
  /** Context time of the first click. */
  let origin = 0;
  /** The bar the last reading fell in: readings only move forward, so the next search starts here. */
  let bar = 1;
  let place: MetronomePlace = { click: null, bar: 0, elapsedSeconds: 0 };

  /** The last click at or before `t` seconds. */
  function clickAt(c: MetronomeConfig, t: number): Click | null {
    if (t < 0) return null;
    while (barStart(c, bar + 1) <= t) bar++;
    let found: Click | null = null;
    for (const click of clicks(c, bar, bar)) {
      if (click.time > t) break;
      found = click;
    }
    return found;
  }

  function plan(c: MetronomeConfig, from: number, cut: "none" | "unstarted"): void {
    const sources = { metronome: c, speed: 1, ...(drums === undefined ? {} : { metronomeDrums: drums.round }) };
    scheduler?.start({ sources, metronome: true, origin, from, ...(drums === undefined ? {} : { mix: drums.mix }), ...(drums?.click === false ? { filter: (e) => e.voice !== "click" } : {}) }, cut);
  }

  function stop(): void {
    scheduler?.stop("unstarted");
    cfg = undefined;
    place = { ...place, click: null, bar: 0 };
  }

  function read(): void {
    const c = cfg;
    if (c === undefined) return;
    const { clock } = deps.audio();
    const t = visualAudioTime(clock.now(), clock.outputLatency(), deps.latencyMs()) - origin;
    if (c.timerSeconds !== undefined && t >= c.timerSeconds) {
      stop();
      place = { ...place, elapsedSeconds: c.timerSeconds };
    } else if (t >= 0) {
      place = { click: clickAt(c, t), bar, elapsedSeconds: Math.floor(t) };
    }
    deps.onTick();
  }

  return {
    get running() {
      return cfg !== undefined;
    },
    get bar() {
      return bar;
    },
    start(next, playing) {
      drums = playing;
      const audio = deps.audio();
      scheduler ??= createScheduler({
        now: audio.clock.now,
        setInterval: audio.setInterval,
        clearInterval: audio.clearInterval,
        isHidden: audio.isHidden,
        ...(audio.onVisibilityChange === undefined ? {} : { onVisibilityChange: audio.onVisibilityChange }),
        sink: audio.sink,
        onTick: read,
      });
      cfg = next;
      bar = 1;
      place = { click: null, bar: 1, elapsedSeconds: 0 };
      origin = audio.clock.now() + START_LEAD_SECONDS;
      plan(next, 0, "none");
    },
    update(next, playing) {
      drums = playing;
      const old = cfg;
      if (old === undefined) return;
      cfg = next;
      const now = deps.audio().clock.now();
      const t = now - origin;
      if (t > 0) {
        // The same share of the same beat, under the new settings.
        const click = clickAt(old, t);
        const at = click?.bar ?? 1;
        const beats = (t - barStart(old, at)) / (60 / trainerTempo(old, at));
        const time = barStart(next, at) + (beats % next.beatsPerBar) * (60 / trainerTempo(next, at));
        // Past the end of a shorter timer: the next reading stops it.
        origin = now - (Number.isFinite(time) ? time : (next.timerSeconds ?? t));
        bar = at;
      }
      plan(next, now - origin, "unstarted");
    },
    stop,
    place: () => place,
    dispose() {
      stop();
      scheduler?.dispose();
    },
  };
}
