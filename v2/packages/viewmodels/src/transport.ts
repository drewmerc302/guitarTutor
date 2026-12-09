import type {
  Click,
  Confidence,
  MetronomeConfig,
  MetronomeVM,
  SlotMute,
  StrumGridVM,
  StrumPattern,
  Tick,
  TransportControl,
  TransportPosition,
  TransportState,
  TransportVM,
} from "@gt/contracts";
import { countLabels, hand, slotTicks, trainerTempo } from "@gt/generators";
import { deepFreeze } from "./util.js";

/** Timing confidence below which the metric ("Time") clock is not offered. */
export const METRIC_CLOCK_MIN_CONFIDENCE = 0.5;

/** Index of the last entry at or before `tick` in a sorted array of ticks (0 when none). */
function lastAtOrBefore(sorted: readonly number[], tick: Tick): number {
  let found = 0;
  for (let lo = 0, hi = sorted.length - 1; lo <= hi; ) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] as number) <= tick) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/**
 * The transport bar for a transport state and its position.
 *
 * `tempo` is the tempo-map tempo at the position times the speed. `bar` and
 * `barCount` are 1-based for display (the engine's bar index plus one, and 1
 * during a count-in). `loop` gives the 1-based bars of the loop's start and of
 * its last played tick, with the exact ticks. `enabled`: the metric clock is
 * offered only when `confidence.timing` is at least 0.5, speed and count-in only
 * on the metric clock, and the step buttons stop at the ends of the piece.
 * @public
 */
export function transportVM(
  state: TransportState,
  position: TransportPosition,
  source: { confidence: Confidence },
): TransportVM {
  const { barStarts, tempo, endTick } = state.timing;
  const points = tempo.points;
  const at = points[lastAtOrBefore(points.map((p) => p.tick), Math.max(0, position.tick))];
  const barCount = barStarts.length;
  const loop = state.loop;
  const metric = state.mode === "metric";
  const enabled: Record<TransportControl, boolean> = {
    play: !state.playing,
    pause: state.playing,
    "step-forward": position.tick < endTick,
    "step-back": position.tick > 0,
    loop: true,
    speed: metric,
    "count-in": metric,
    "clock-metric": source.confidence.timing >= METRIC_CLOCK_MIN_CONFIDENCE,
    "clock-step": true,
  };
  return deepFreeze({
    playing: state.playing,
    speed: state.speed,
    tempo: (at?.bpm ?? 0) * state.speed,
    loop:
      loop === undefined
        ? null
        : {
            fromBar: lastAtOrBefore(barStarts, loop.a) + 1,
            toBar: lastAtOrBefore(barStarts, Math.max(loop.a, loop.b - 1)) + 1,
            fromTick: loop.a,
            toTick: loop.b,
          },
    countIn: state.countIn,
    clockMode: state.mode,
    bar: position.inCountIn ? 1 : Math.min(Math.max(1, position.bar + 1), Math.max(1, barCount)),
    barCount,
    enabled,
  });
}

function muteOf(strike: string): SlotMute {
  return strike === "chuck" ? "chuck" : strike === "palm" ? "palm" : "none";
}

/**
 * The strumming grid: one slot per pattern character with the hand's direction,
 * whether it touches the strings (an air swing does not), the accent, the mute
 * kind and the count label ("1 + 2 +"). `current` is the slot `tick` (counted
 * from the pattern's start, repeating) falls in, or `null` when stopped.
 * @public
 */
export function strumGridVM(pattern: StrumPattern, tick: Tick | null): StrumGridVM {
  const { slots } = hand(pattern);
  const labels = countLabels(pattern);
  const offsets = slotTicks(pattern);
  const [num, den] = pattern.meter;
  const length = pattern.bars.length * ((num * 3840) / den);
  let current: number | null = null;
  if (tick !== null && length > 0 && offsets.length > 0) {
    current = lastAtOrBefore(offsets, ((tick % length) + length) % length);
  }
  return deepFreeze({
    slotsPerBeat: pattern.slotsPerBeat,
    slots: slots.map((s) => ({
      index: s.index,
      dir: s.dir,
      contact: s.contact,
      accent: s.accent,
      mute: muteOf(s.strike),
      strike: s.strike,
      countLabel: labels[s.index] ?? "",
    })),
    current,
  });
}

/**
 * The metronome display: the tempo of the current bar (speed trainer
 * applied), the beat the latest click is on, whether the bar is a silent
 * training bar, and the trainer's target and the bar its next tempo change
 * starts at (the current bar once the target is reached).
 * @public
 */
export function metronomeVM(config: MetronomeConfig, click: Click | null): MetronomeVM {
  const bar = Math.max(1, click?.bar ?? 1);
  const bpm = trainerTempo(config, bar);
  const t = config.trainer;
  let trainer: MetronomeVM["trainer"] = null;
  if (t !== undefined) {
    const reached = bpm === t.target;
    trainer = {
      target: t.target,
      nextChangeBar: reached ? bar : (Math.floor((bar - 1) / t.everyBars) + 1) * t.everyBars + 1,
    };
  }
  return deepFreeze({
    bpm,
    beatsPerBar: config.beatsPerBar,
    subdivision: config.subdivision,
    levels: [...config.levels],
    currentBeat: click === null ? null : click.beat,
    silent: click !== null && !click.audible && click.level !== "silent",
    trainer,
  });
}
