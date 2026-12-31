import type { AudioSources, BackingPlan, MetronomeInput } from "@gt/contracts";
import { clicks, resolveMetronome } from "@gt/generators";
import { describe, expect, it } from "vitest";
import { clickEvents, metronomeDrumEvents, planWindow } from "../src/index.js";

/** Two bars of four: a kick on every beat of the first, a snare on the third beat of the second, and one late hat. */
const round: BackingPlan = {
  ppq: 960,
  meter: [4, 4],
  bars: 2,
  drums: [
    ...[0, 960, 1920, 2880].map((tick) => ({ tick, piece: "kick" as const, velocity: 0.9 })),
    { tick: 3840 + 1920, piece: "snare", velocity: 0.5, key: 45 },
    { tick: 7679, piece: "hat", velocity: 0.3 },
  ],
  comping: [],
  bass: [],
};
const sources = (input: MetronomeInput, over: Partial<AudioSources> = {}): AudioSources => ({ metronome: resolveMetronome({ bpm: 120, beatsPerBar: 4, ...input }), metronomeDrums: round, speed: 1, ...over });
const times = (s: AudioSources, piece: string, t0: number, t1: number): number[] => metronomeDrumEvents(s, { t0, t1 }).filter((e) => e.piece === piece).map((e) => e.time);

describe("the drums of the metronome", () => {
  it("go round the bars of the metronome, each hit once in windows end to end", () => {
    const s = sources({});
    expect(times(s, "kick", 0, 8)).toEqual([0, 0.5, 1, 1.5, 4, 4.5, 5, 5.5]);
    expect(times(s, "snare", 0, 8)).toEqual([3, 7]);
    const whole = metronomeDrumEvents(s, { t0: 0, t1: 20 });
    const windows = Array.from({ length: 160 }, (_, i) => metronomeDrumEvents(s, { t0: i / 8, t1: (i + 1) / 8 })).flat();
    expect(windows).toEqual(whole);
    expect(whole.find((e) => e.piece === "snare")).toMatchObject({ velocity: 0.5, key: 45 });
  });

  it("start each bar with its click while the tempo climbs", () => {
    const s = sources({ trainer: { step: 20, everyBars: 1, target: 200 } });
    const cfg = s.metronome;
    if (cfg === undefined) throw new Error("metronome");
    const downbeats = [...clicks(cfg, 1, 9)].filter((c) => c.beat === 1 && c.bar % 2 === 1).map((c) => c.time);
    const kicks = times(s, "kick", 0, (downbeats.at(-1) ?? 0) + 0.01);
    for (const t of downbeats) expect(Math.min(...kicks.map((k) => Math.abs(k - t)))).toBeLessThan(1e-9);
  });

  it("keep out of the count-in and the silent bars, and end with the timer", () => {
    const s = sources({ countInBars: 1, silentBars: { play: 1, mute: 1 }, timerSeconds: 5 });
    expect(times(s, "kick", -4, 20)).toEqual([0, 0.5, 1, 1.5, 4, 4.5]);
    expect(times(s, "snare", -4, 20)).toEqual([]);
    expect(clickEvents(s, { t0: -4, t1: 0 })).toHaveLength(4);
  });

  it("are planned with the clicks, and not at all without a metronome", () => {
    const s = sources({});
    expect(planWindow(s, 0, 2).map((e) => e.voice).sort()).toEqual(["click", "click", "click", "click", "drum", "drum", "drum", "drum"]);
    expect(planWindow({ metronomeDrums: round, speed: 1 }, 0, 2)).toEqual([]);
    expect(metronomeDrumEvents(s, { t0: 2, t1: 2 })).toEqual([]);
  });
});
