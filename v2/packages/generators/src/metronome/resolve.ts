import type {
  ClickLevel,
  MetronomeConfig,
  MetronomeInput,
  SilentBars,
  SpeedTrainer,
  Subdivision,
} from "@gt/contracts";

const BPM_MIN = 20;
const BPM_MAX = 400;
const BEATS_MIN = 1;
const BEATS_MAX = 16;
const COUNT_IN_MAX = 8;
const BARS_MAX = 64;
const STEP_MAX = 100;
const TIMER_MAX = 86400;

const SUBDIVISIONS: readonly Subdivision[] = [1, 2, 3, 4, 5, 6, 8];
const LEVELS: readonly ClickLevel[] = ["accent", "normal", "soft", "silent"];
const BEAT_UNITS = [
  "half",
  "quarter",
  "eighth",
  "sixteenth",
  "dotted-half",
  "dotted-quarter",
  "dotted-eighth",
] as const;

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function nearestSubdivision(value: number): Subdivision {
  let best: Subdivision = 1;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const s of SUBDIVISIONS) {
    const d = Math.abs(s - value);
    if (d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  return best;
}

/**
 * The default level of one click: an accent on the bar's first click, normal
 * on the other beats, soft on the subdivisions between beats.
 */
function defaultLevel(beatIndex: number, sub: number): ClickLevel {
  if (sub > 0) return "soft";
  return beatIndex === 0 ? "accent" : "normal";
}

function resolveTrainer(input: SpeedTrainer | undefined): SpeedTrainer | undefined {
  if (input === undefined || input === null) return undefined;
  const { step, everyBars, target } = input;
  if (![step, everyBars, target].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return undefined;
  }
  const s = clamp(Math.round(step), -STEP_MAX, STEP_MAX);
  if (s === 0) return undefined;
  return {
    step: s,
    everyBars: clamp(Math.round(everyBars), 1, BARS_MAX),
    target: clamp(target, BPM_MIN, BPM_MAX),
  };
}

function resolveSilentBars(input: SilentBars | undefined): SilentBars | undefined {
  if (input === undefined || input === null) return undefined;
  const { play, mute } = input;
  if (![play, mute].every((v) => typeof v === "number" && Number.isFinite(v))) return undefined;
  return {
    play: clamp(Math.round(play), 1, BARS_MAX),
    mute: clamp(Math.round(mute), 1, BARS_MAX),
  };
}

/**
 * Clamp and default a user input into a complete metronome configuration.
 * Non-finite numbers fall back to defaults (120 bpm, 4 beats, quarter
 * pulse, no subdivision); a subdivision outside the allowed set snaps to the
 * nearest one; swing is dropped (50) unless the subdivision is 2; a speed
 * trainer or silent-bar block with a non-finite field is dropped.
 */
export function resolveMetronome(input: MetronomeInput): MetronomeConfig {
  const bpm = clamp(finiteOr(input.bpm, 120), BPM_MIN, BPM_MAX);
  const beatsPerBar = clamp(Math.round(finiteOr(input.beatsPerBar, 4)), BEATS_MIN, BEATS_MAX);
  const beatUnit =
    input.beatUnit !== undefined && BEAT_UNITS.includes(input.beatUnit) ? input.beatUnit : "quarter";
  const subdivision = nearestSubdivision(finiteOr(input.subdivision, 1));
  const swing = subdivision === 2 ? clamp(finiteOr(input.swing, 50), 50, 75) : 50;

  const given = Array.isArray(input.levels) ? input.levels : [];
  const levels: ClickLevel[] = [];
  for (let beat = 0; beat < beatsPerBar; beat++) {
    for (let sub = 0; sub < subdivision; sub++) {
      const candidate = given[beat * subdivision + sub];
      levels.push(
        candidate !== undefined && LEVELS.includes(candidate)
          ? candidate
          : defaultLevel(beat, sub),
      );
    }
  }

  const cfg: MetronomeConfig = {
    bpm,
    beatsPerBar,
    beatUnit,
    subdivision,
    swing,
    levels,
    countInBars: clamp(Math.round(finiteOr(input.countInBars, 0)), 0, COUNT_IN_MAX),
  };
  const trainer = resolveTrainer(input.trainer);
  if (trainer) cfg.trainer = trainer;
  const silentBars = resolveSilentBars(input.silentBars);
  if (silentBars) cfg.silentBars = silentBars;
  const timer = input.timerSeconds;
  if (typeof timer === "number" && Number.isFinite(timer) && timer > 0) {
    cfg.timerSeconds = Math.min(timer, TIMER_MAX);
  }
  return cfg;
}
