import type {
  AudioSources,
  BarSpan,
  ClickAudioEvent,
  DrumAudioEvent,
  DrumHit,
  MetronomeConfig,
  Seconds,
  TimeRange,
  Timeline,
} from "@gt/contracts";
import { clicks, trainerTempo } from "@gt/generators";
import { ticksToSeconds } from "@gt/timeline";
import { CLICK_SECONDS, CLICK_VELOCITY, DRUM_SECONDS } from "./constants.js";
import { loopSpan, planLooped } from "./loop.js";
import { clampSpeed, lowerBound, playSeconds } from "./time.js";

/** Slack when picking the bars a window can touch; the exact test is on each click's time. */
const PAD = 1e-6;

/** Ticks per counted beat of a bar: the transport's rule (a quarter, an eighth in x/8, a dotted quarter in compound meters). */
function beatTicksOf(timeSig: readonly number[]): number {
  const beats = timeSig[0] ?? 4;
  const unit = timeSig[1] ?? 4;
  const compound = beats > 3 && beats % 3 === 0;
  if (unit === 8) return compound ? 3 * 480 : 480;
  if (unit === 16) return compound ? 3 * 240 : 240;
  return 960;
}

function isMutedBar(cfg: MetronomeConfig, bar: number): boolean {
  const s = cfg.silentBars;
  if (s === undefined || bar < 1) return false;
  return (bar - 1) % (s.play + s.mute) >= s.play;
}

function click(level: "accent" | "normal" | "soft", time: Seconds): ClickAudioEvent {
  return { voice: "click", time, duration: CLICK_SECONDS, velocity: CLICK_VELOCITY[level], level };
}

/**
 * Clicks of a timeline's bars: one grid per bar span from the bar's meter,
 * timed through the timeline's tempo map. Count-in bars come before tick 0,
 * shaped like bar 0.
 */
function timelineSource(
  cfg: MetronomeConfig,
  timeline: Timeline,
  speed: number,
): (lo: Seconds, hi: Seconds) => ClickAudioEvent[] {
  const { bars, tempo } = timeline;
  return (lo, hi) => {
    const out: ClickAudioEvent[] = [];

    /** `number` is the 1-based bar number; `shift` moves the bar's nominal seconds (count-in bars). */
    const emit = (bar: BarSpan, number: number, shift: Seconds): void => {
      const beat = beatTicksOf(bar.timeSig);
      const muted = isMutedBar(cfg, number);
      const sub = cfg.subdivision;
      for (let b = 0; bar.startTick + b * beat < bar.endTick; b++) {
        for (let s = 0; s < sub; s++) {
          const level = cfg.levels[b * sub + s] ?? "normal";
          if (muted || level === "silent") continue;
          const offset = sub === 2 && s === 1 ? cfg.swing / 100 : s / sub;
          const tick = bar.startTick + (b + offset) * beat;
          if (tick >= bar.endTick) continue;
          const nominal = ticksToSeconds(tempo, tick) + shift;
          if (cfg.timerSeconds !== undefined && nominal >= cfg.timerSeconds) continue;
          const time = nominal / speed;
          if (time >= lo && time < hi) out.push(click(level, time));
        }
      }
    };

    const first = bars[0];
    if (lo < 0 && first !== undefined) {
      const length = ticksToSeconds(tempo, first.endTick) - ticksToSeconds(tempo, first.startTick);
      for (let c = 1 - cfg.countInBars; c <= 0; c++) {
        emit(first, c, (c - 1) * length - ticksToSeconds(tempo, first.startTick));
      }
    }
    const endOf = (i: number): number => playSeconds(tempo, (bars[i] as BarSpan).endTick, speed);
    for (let i = lowerBound(bars.length, endOf, lo - PAD); i < bars.length; i++) {
      const bar = bars[i] as BarSpan;
      if (playSeconds(tempo, bar.startTick, speed) >= hi + PAD) break;
      emit(bar, bar.index + 1, 0);
    }
    return out;
  };
}

/** Time of the first click of bar `n`, or Infinity when the timer ended the click before it. Non-decreasing in `n`. */
function barStart(cfg: MetronomeConfig, n: number): Seconds {
  const r = clicks(cfg, n, n).next();
  return r.done === true ? Number.POSITIVE_INFINITY : r.value.time;
}

/** The last bar `n >= first` whose start satisfies `keep`, or `first` when none does. */
function lastBar(cfg: MetronomeConfig, first: number, keep: (start: Seconds) => boolean): number {
  if (!keep(barStart(cfg, first))) return first;
  let step = 1;
  while (keep(barStart(cfg, first + step))) step *= 2;
  let lo = first;
  let hi = first + step;
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2);
    if (keep(barStart(cfg, mid))) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The bars from `first` on that a window can touch, found by a search rather than a walk from bar 1. */
function barsIn(cfg: MetronomeConfig, first: number, lo: Seconds, hi: Seconds): { from: number; to: number } {
  const to = lastBar(cfg, first, (start) => start < hi + PAD);
  return { from: Math.min(to, lastBar(cfg, first, (start) => start <= lo - PAD)), to };
}

/** Clicks of the metronome's own tempo and meter. */
function metronomeSource(cfg: MetronomeConfig, speed: number): (lo: Seconds, hi: Seconds) => ClickAudioEvent[] {
  return (lo, hi) => {
    const { from, to } = barsIn(cfg, 1 - cfg.countInBars, lo * speed, hi * speed);
    const out: ClickAudioEvent[] = [];
    for (const c of clicks(cfg, from, to)) {
      if (!c.audible || c.level === "silent") continue;
      const time = c.time / speed;
      if (time >= lo && time < hi) out.push(click(c.level, time));
    }
    return out;
  };
}

/**
 * Click events with start times in `[range.t0, range.t1)`, in time order.
 *
 * With a timeline the click follows its bar spans and tempo map and the
 * metronome's `bpm`, `beatsPerBar` and `beatUnit` are ignored (levels,
 * subdivision, swing, silent bars, count-in and timer still apply; silent bars
 * count the timeline's bars from 1; the count-in is `countInBars` bars shaped
 * like bar 0 before tick 0, at negative times). Without one the metronome's
 * own tempo, meter and speed trainer drive it, through `clicks`.
 *
 * Inaudible clicks (silent bars, `silent` level) make no sound and are not
 * planned. `timerSeconds` counts seconds at speed 1, like `clicks` does. A
 * click lasts {@link CLICK_SECONDS} of playback time whatever the speed;
 * velocity follows the level.
 *
 * Without a timeline a loop needs `tempo` to read its ticks; without one the
 * loop is ignored (as it is for any plan with no tempo map).
 * @public
 */
export function clickEvents(sources: AudioSources, range: TimeRange): ClickAudioEvent[] {
  const cfg = sources.metronome;
  if (cfg === undefined) return [];
  const speed = clampSpeed(sources.speed);
  const query =
    sources.timeline === undefined ? metronomeSource(cfg, speed) : timelineSource(cfg, sources.timeline, speed);
  const span = loopSpan(sources.loop, sources.timeline?.tempo ?? sources.tempo, speed);
  return planLooped(query, span, range.t0, range.t1);
}

/**
 * The drums of `sources.metronomeDrums` with start times in
 * `[range.t0, range.t1)`, in time order: bar `n` of the metronome plays bar
 * `n - 1` of the round, counted round it, as long as the metronome's bar is.
 * Silent bars have none, and none starts at or past the timer. Nothing is
 * planned with a timeline or without a metronome, and a loop is ignored.
 * @public
 */
export function metronomeDrumEvents(sources: AudioSources, range: TimeRange): DrumAudioEvent[] {
  const { metronome: cfg, metronomeDrums: round } = sources;
  if (cfg === undefined || round === undefined || round.bars < 1 || sources.timeline !== undefined || !(range.t0 < range.t1)) return [];
  const speed = clampSpeed(sources.speed);
  const [beats, unit] = round.meter;
  const barTicks = (beats * 4 * round.ppq) / unit;
  const out: DrumAudioEvent[] = [];
  const { from, to } = barsIn(cfg, 1, range.t0 * speed, range.t1 * speed);
  for (let bar = from; bar <= to; bar++) {
    const start = barStart(cfg, bar);
    if (isMutedBar(cfg, bar) || !Number.isFinite(start)) continue;
    const perTick = (cfg.beatsPerBar * 60) / trainerTempo(cfg, bar) / barTicks;
    const lead = ((bar - 1) % round.bars) * barTicks;
    for (let i = lowerBound(round.drums.length, (k) => (round.drums[k] as DrumHit).tick, lead); i < round.drums.length; i++) {
      const hit = round.drums[i] as DrumHit;
      if (hit.tick >= lead + barTicks) break;
      const nominal = start + (hit.tick - lead) * perTick;
      const time = nominal / speed;
      if (time < range.t0 || time >= range.t1 || (cfg.timerSeconds !== undefined && nominal >= cfg.timerSeconds)) continue;
      out.push({ voice: "drum", time, duration: DRUM_SECONDS, velocity: hit.velocity, piece: hit.piece, ...(hit.key === undefined ? {} : { key: hit.key }) });
    }
  }
  return out;
}
