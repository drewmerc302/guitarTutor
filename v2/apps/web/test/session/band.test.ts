import type { AudioEvent } from "@gt/contracts";
import { slotTicks } from "@gt/generators";
import { describe, expect, it } from "vitest";
import { NO_BAND, NO_DRUMS, bandPlan, beatFor, beatsFor, mixOf, readBand, readDrums, swingWith, type Band } from "../../src/session/band";
import { PRESETS, patternOf } from "../../src/session/make";
import { chordOf } from "../../src/session/music";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { must, sessionRig, type SessionRig } from "./rig";

const FULL: Band = { ...NO_BAND, drums: { ...NO_BAND.drums, on: true }, bass: { ...NO_BAND.bass, on: true } };
const preset = (id: string) => {
  const found = PRESETS.find((p) => p.id === id);
  if (found === undefined) throw new Error(id);
  return found;
};
const instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

describe("the beats of a pattern", () => {
  it("are in its meter, and there is at least one for every pattern", () => {
    for (const p of PRESETS) {
      expect(beatsFor(p).length, p.name).toBeGreaterThan(0);
      for (const g of beatsFor(p)) expect(g.meter, p.name).toEqual(p.meter);
    }
    expect(beatsFor(preset("S03"))).toHaveLength(6);
    expect(beatsFor(preset("S04")).map((g) => g.name)).toEqual(["Waltz", "Swung waltz"]);
  });

  it("share their off-beats with it: no hit lands beside a strum", () => {
    const chord = chordOf("A");
    if (chord === undefined) throw new Error("A");
    for (const p of PRESETS)
      for (const g of beatsFor(p)) {
        const band = { ...FULL, beat: g.id };
        const strum = patternOf(p, swingWith(band, p));
        // Eight bars, so that it has ghost notes, a small fill's bars and the big one.
        const plan = bandPlan(band, p, [{ chord, bars: 8 }], strum, instrument);
        const beats = p.meter[1] === 8 ? p.meter[0] / 3 : p.meter[0];
        const bar = beats * (p.meter[1] === 8 ? 1440 : 960);
        const strums = Array.from({ length: 9 }, (_, b) => slotTicks({ ...strum, bars: strum.bars.slice(0, 1) }).map((t) => b * bar + t)).flat();
        for (const hit of plan?.drums ?? []) {
          const near = Math.min(...strums.map((t) => Math.abs(t - hit.tick)));
          // On a strum, give or take a hand's 11 ticks, or a sixteenth of a straight beat away from the nearest: never a stumble in between.
          expect(near <= 11 || near >= 149, `${p.name} with ${g.name}: ${String(near)} ticks apart`).toBe(true);
        }
        expect(plan?.drums.length, p.name).toBeGreaterThan(0);
        expect(plan?.comping).toEqual([]);
      }
  });

  it("come back when the pattern does", () => {
    const band = { ...FULL, beat: "half-time" };
    expect(beatFor(band, preset("S04"))?.id).toBe("waltz");
    expect(beatFor(band, preset("S03"))?.id).toBe("half-time");
  });

  it("are read back only whole", () => {
    expect(readBand(JSON.parse(JSON.stringify(FULL)))).toEqual(FULL);
    for (const bad of [null, {}, { ...FULL, beat: "polka" }, { ...FULL, bass: { on: true } }, { ...FULL, drums: { on: true, level: 900 } }]) expect(readBand(bad)).toBeUndefined();
  });
});

/** What still sounds or will, of one voice. */
const heard = (r: SessionRig, voice: AudioEvent["voice"]): number[] => r.sink.voices.filter((v) => v.event.voice === voice).map((v) => v.start);
const strumming = (r: SessionRig) => r.session.practice.getState().strumming;

async function playing(): Promise<SessionRig> {
  const r = await sessionRig();
  r.session.practice.commands.openTopic("progressions");
  must(r.session.practice.commands.start("strumming"));
  r.world.seconds(1);
  return r;
}

describe("the drums of the metronome", () => {
  const clicking = async (r: SessionRig): Promise<void> => {
    must(r.session.practice.commands.changeDrill("click"));
    r.session.practice.commands.setTempo(120);
    must(r.session.practice.commands.start("click"));
    await Promise.resolve();
  };

  it("play its bars with the click or without it, and none is the click as it was", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.practice;
    await clicking(r);
    r.world.seconds(2);
    expect(heard(r, "drum")).toEqual([]);
    expect(getState().metronome.drums).toMatchObject({ beat: null, click: true });
    commands.setDrumBeat("rock");
    r.world.seconds(4);
    const [first = 0] = heard(r, "click");
    const kicks = r.sink.voices.filter((v) => v.event.voice === "drum" && v.event.piece === "kick").map((v) => (v.start - first) / 2);
    // A bar lasts two seconds, and each begins with a kick on the click.
    expect(kicks.filter((k) => Math.abs(k - Math.round(k)) < 1e-6).length).toBeGreaterThanOrEqual(2);
    commands.setDrumClick(false);
    r.world.seconds(0.2);
    const clicksBefore = heard(r, "click").length;
    const drumsBefore = heard(r, "drum").length;
    r.world.seconds(4);
    expect(heard(r, "click")).toHaveLength(clicksBefore);
    expect(heard(r, "drum").length).toBeGreaterThan(drumsBefore + 15);
    commands.setDrumBeat(null);
    r.world.seconds(1);
    expect(heard(r, "click").length).toBeGreaterThan(clicksBefore);
  });

  it("go with the beats in a bar: another beat where the chosen one does not fit, none in five, and the chosen one again in four", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.practice;
    must(commands.changeDrill("click"));
    commands.setDrumBeat("shuffle");
    commands.setDrumClick(false);
    const now = (): unknown => getState().metronome.drums;
    expect(getState().metronome.drums.beats).toHaveLength(6);
    expect(getState().drill.title).toBe("Shuffle drums");
    commands.setBeats(3);
    expect(now()).toMatchObject({ beat: "waltz", click: false });
    commands.setBeats(5);
    expect(now()).toMatchObject({ beat: null, beats: [] });
    expect(getState().drill.title).toBe("Just a click");
    // Without drums the click is heard, whatever was chosen for it.
    must(commands.start("click"));
    r.world.seconds(2);
    expect(heard(r, "click").length).toBeGreaterThan(1);
    expect(heard(r, "drum")).toEqual([]);
    commands.setBeats(6);
    expect(now()).toMatchObject({ beat: "six-eight-rock" });
    commands.setBeats(4);
    expect(now()).toMatchObject({ beat: "shuffle", click: false });
    commands.setDrumBeat("waltz");
    expect(now()).toMatchObject({ beat: "shuffle" });
  });

  it("bring their swing to the eighths of the click, which can be set after that", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.practice;
    must(commands.changeDrill("click"));
    commands.setDrumBeat("shuffle");
    commands.setSubdivision(2);
    expect(getState().metronome.swing).toBe(67);
    commands.setSwing(60);
    commands.setDrumClick(false);
    expect(getState().metronome.swing).toBe(60);
    commands.setDrumBeat("rock");
    expect(getState().metronome.swing).toBe(50);
  });

  it("start with the first beat when they are asked for alone, and no drums brings the click back for good", async () => {
    const r = await sessionRig();
    const { commands, getState } = r.session.practice;
    await clicking(r);
    commands.setDrumClick(false);
    expect(getState().metronome.drums).toMatchObject({ beat: "rock", click: false });
    r.world.seconds(0.2);
    const clicks = heard(r, "click").length;
    r.world.seconds(2);
    expect(heard(r, "click")).toHaveLength(clicks);
    expect(heard(r, "drum").length).toBeGreaterThan(5);
    commands.setDrumBeat(null);
    expect(getState().metronome.drums).toMatchObject({ beat: null, click: true });
    commands.setDrumBeat("soft");
    expect(getState().metronome.drums).toMatchObject({ beat: "soft", click: true });
  });

  it("are there again at the next visit", async () => {
    const first = await sessionRig();
    const { commands } = first.session.practice;
    must(commands.changeDrill("click"));
    commands.setDrumBeat("half-time");
    commands.setDrumClick(false);
    await Promise.resolve();
    const second = await sessionRig({ subjects: first.subjects });
    must(second.session.practice.commands.changeDrill("click"));
    expect(second.session.practice.getState().metronome.drums).toMatchObject({ beat: "half-time", click: false });
  });

  it("are read back only where they make sense", () => {
    expect(readDrums({ beat: "rock", click: false })).toEqual({ beat: "rock", click: false });
    for (const bad of [undefined, null, 3, {}, { beat: "polka", click: false }]) expect(readDrums(bad)).toEqual(NO_DRUMS);
  });
});

describe("the band of a progression", () => {
  it("is silent until it is asked for, and the click gives way to the drums until it is asked for too", async () => {
    const r = await playing();
    const { commands, getState } = r.session.practice;
    expect(heard(r, "drum")).toEqual([]);
    expect(getState().click).toBe(true);
    commands.setBandPart("drums", { on: true });
    expect(getState().click).toBe(false);
    r.world.seconds(7);
    expect(heard(r, "drum").length).toBeGreaterThan(8);
    commands.setClick(true);
    expect(getState().click).toBe(true);
    commands.setBandPart("drums", { on: false });
    expect(getState().click).toBe(true);
    expect(getState().playing).toBe("strumming");
  });

  it("comes in at the next bar line, with every beat before it and after it played once", async () => {
    const r = await playing();
    const { commands } = r.session.practice;
    // At 80 bpm a bar lasts three seconds, and one second of the first has sounded.
    const [first = 0] = heard(r, "click");
    commands.setBandPart("bass", { on: true });
    must(commands.setBeat("shuffle"));
    r.world.seconds(8);
    expect(Math.min(...heard(r, "bass"))).toBeCloseTo(first + 3, 3);
    const beats = heard(r, "click").map((t) => (t - first) / 0.75);
    beats.forEach((b, i) => expect(b).toBeCloseTo(i, 3));
    // The levels are heard at once and change nothing else.
    const calls = r.sink.calls.length;
    commands.setBandPart("bass", { on: true, level: 40 });
    commands.setBandPart("guitar", { on: false });
    expect(r.sink.calls).toHaveLength(calls);
    expect(r.sink.mix).toEqual({ drums: 0, bass: expect.closeTo(0.16, 5) as number, guitar: 0 });
  });

  it("changes its beat for a pattern in another meter and says so, and never the tempo", async () => {
    const r = await playing();
    const { commands } = r.session.practice;
    must(commands.setBeat("half-time"));
    const tempo = r.session.practice.getState().tempo;
    must(commands.setPattern("S04"));
    expect(strumming(r).band).toMatchObject({ beat: "waltz", beats: [{ label: "Waltz" }, { label: "Swung waltz" }] });
    expect(r.session.shell.getState().toast?.text).toBe("The beat is now Waltz, which fits Waltz downs");
    expect(commands.setBeat("rock")).toMatchObject({ ok: false });
    must(commands.setPattern("S03"));
    expect(strumming(r).band.beat).toBe("half-time");
    expect(r.session.practice.getState().tempo).toBe(tempo);
  });

  it("is kept with a saved progression, which plays with it on its page; one saved without it has none", async () => {
    const storage = createMemoryStorage();
    const r = await sessionRig({ storage });
    const { commands } = r.session.practice;
    commands.openTopic("progressions");
    must(commands.save("Alone"));
    must(commands.setBeat("shuffle"));
    commands.setBandPart("bass", { on: true, level: 60 });
    must(commands.save("Together"));
    const again = await sessionRig({ storage });
    const id = (title: string): string => again.session.library.getState().rows.find((x) => x.title === title)?.id ?? "";
    must(await again.session.library.commands.openItem(id("Alone")));
    must(again.session.practice.commands.start("strumming"));
    again.world.seconds(4);
    expect(heard(again, "drum")).toEqual([]);
    must(await again.session.library.commands.openItem(id("Together")));
    must(again.session.practice.commands.start("strumming"));
    again.world.seconds(4);
    expect(heard(again, "drum").length).toBeGreaterThan(4);
    expect(heard(again, "bass").length).toBeGreaterThan(0);
    expect(again.sink.mix).toEqual(mixOf({ ...FULL, bass: { on: true, level: 60 } }));
  });
});
