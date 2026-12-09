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
 */
export function* clicks(cfg: MetronomeConfig, fromBar: number, toBar: number): Generator<Click> {
  const first = Math.max(Math.floor(fromBar), 1 - cfg.countInBars);
  const last = Math.floor(toBar);
  if (first > last) return;

  // Time at the start of bar `first`.
  let barStart = 0;
  if (first <= 0) {
    for (let b = first; b <= 0; b++) barStart -= barSeconds(cfg, b);
  } else {
    for (let b = 1; b < first; b++) barStart += barSeconds(cfg, b);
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
