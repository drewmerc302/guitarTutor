import type { Click, MetronomeConfig } from "@gt/contracts";

/**
 * The tempo of a bar under the speed trainer. Bars 1 and below (including
 * the count-in) play at the configured bpm; every `everyBars` bars the tempo
 * moves by `step` toward `target` and holds there.
 */
export function trainerTempo(cfg: MetronomeConfig, bar: number): number {
  const t = cfg.trainer;
  if (t === undefined || bar <= 1) return cfg.bpm;
  const climbing = t.step > 0;
  if (climbing ? t.target <= cfg.bpm : t.target >= cfg.bpm) return cfg.bpm;
  const steps = Math.floor((bar - 1) / t.everyBars);
  const raw = cfg.bpm + t.step * steps;
  return climbing ? Math.min(raw, t.target) : Math.max(raw, t.target);
}

function barSeconds(cfg: MetronomeConfig, bar: number): number {
  return (cfg.beatsPerBar * 60) / trainerTempo(cfg, bar);
}

/**
 * Seconds from the start of bar 1 to the start of bar `n + 1` (the total of
 * bars 1 to `n`). The trainer tempo is constant within each `everyBars`
 * segment and constant forever once the target is reached, so this walks
 * segments (at most a few hundred) instead of bars.
 */
function secondsOfBars(cfg: MetronomeConfig, n: number): number {
  const every = cfg.trainer?.everyBars ?? 1;
  let total = 0;
  let bar = 1;
  let remaining = n;
  while (remaining > 0) {
    const plateau = trainerTempo(cfg, bar) === trainerTempo(cfg, bar + every);
    const count = plateau ? remaining : Math.min(remaining, every - ((bar - 1) % every));
    total += count * barSeconds(cfg, bar);
    bar += count;
    remaining -= count;
  }
  return total;
}

function isMutedBar(cfg: MetronomeConfig, bar: number): boolean {
  const s = cfg.silentBars;
  if (s === undefined || bar < 1) return false;
  return (bar - 1) % (s.play + s.mute) >= s.play;
}

/**
 * Pure iterator of the clicks of bars `fromBar` to `toBar` inclusive. Bar 1
 * starts at time 0; count-in bars (0 and below) have negative times. Times
 * stay continuous across speed-trainer tempo changes. Clicks of silent bars
 * and of `silent` level are emitted with `audible: false`. Clicks at or past
 * `timerSeconds` (measured from bar 1) are not emitted and end the iteration.
 *
 * `bpm` counts beats of `beatUnit`, so `beatUnit` only labels the pulse and
 * does not change timing: a beat always lasts `60 / bpm` seconds.
 *
 * `fromBar` must be finite and `toBar` must be finite unless `timerSeconds`
 * bounds the run; otherwise nothing is yielded (a non-finite `fromBar`, or an
 * unbounded run, would never end).
 */
export function* clicks(cfg: MetronomeConfig, fromBar: number, toBar: number): Generator<Click> {
  if (!Number.isFinite(fromBar) || Number.isNaN(toBar)) return;
  if (!Number.isFinite(toBar) && cfg.timerSeconds === undefined) return;
  const first = Math.max(Math.floor(fromBar), 1 - cfg.countInBars);
  const last = Math.floor(toBar);
  if (first > last) return;

  // Time at the start of bar `first`.
  let barStart = 0;
  if (first <= 0) {
    for (let b = first; b <= 0; b++) barStart -= barSeconds(cfg, b);
  } else {
    barStart = secondsOfBars(cfg, first - 1);
  }

  const sub = cfg.subdivision;
  for (let bar = first; bar <= last; bar++) {
    const beatSeconds = 60 / trainerTempo(cfg, bar);
    const muted = isMutedBar(cfg, bar);
    for (let beat = 1; beat <= cfg.beatsPerBar; beat++) {
      for (let s = 0; s < sub; s++) {
        const offset = sub === 2 && s === 1 ? cfg.swing / 100 : s / sub;
        const time = barStart + (beat - 1 + offset) * beatSeconds;
        if (cfg.timerSeconds !== undefined && time >= cfg.timerSeconds) return;
        const level = cfg.levels[(beat - 1) * sub + s] ?? "normal";
        yield { time, bar, beat, sub: s, level, audible: !muted && level !== "silent" };
      }
    }
    barStart += barSeconds(cfg, bar);
  }
}
