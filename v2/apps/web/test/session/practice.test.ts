import { describe, expect, it } from "vitest";
import type { ClickAudioEvent } from "@gt/contracts";
import { DAY_MS, must, sessionRig, type SessionRig } from "./rig";

const clicksOf = (r: SessionRig): { start: number; level: string }[] =>
  r.sink
    .handedOver()
    .filter((h) => h.event.voice === "click")
    .map((h) => ({ start: h.start, level: (h.event as ClickAudioEvent).level }));

describe("practice: metronome", () => {
  it("clicks on the audio clock at the tempo, with the accents chosen, and shows where it is", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.start();
    expect(practice.getState().metronome.running).toBe(true);
    r.world.seconds(4);
    const clicks = clicksOf(r);
    expect(clicks.length).toBeGreaterThanOrEqual(8);
    clicks.slice(1).forEach((c, i) => expect(c.start - (clicks[i]?.start ?? 0)).toBeCloseTo(0.5, 6));
    expect(clicks.slice(0, 5).map((c) => c.level)).toEqual(["accent", "normal", "normal", "normal", "accent"]);
    const beat = practice.beat.get();
    expect(beat.bar).toBeGreaterThanOrEqual(2);
    expect(beat.elapsedSeconds).toBeGreaterThanOrEqual(3);
    expect(beat.metronome.currentBeat).not.toBeNull();
    practice.commands.stop();
    expect(practice.getState().metronome.running).toBe(false);
    expect(practice.beat.get().metronome.currentBeat).toBeNull();
    expect(r.world.pending().intervals).toBeLessThan(2);
  });

  it("cycles a click through accent, normal, soft and silent", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    const level = (): string | undefined => practice.getState().metronome.levels[0];
    const seen = [level()];
    for (let i = 0; i < 4; i++) {
      practice.commands.cycleAccent(0);
      seen.push(level());
    }
    expect(seen).toEqual(["accent", "normal", "soft", "silent", "accent"]);
    expect(() => practice.commands.cycleAccent(99)).not.toThrow();
  });

  it("keeps the accents in step with beats and subdivision, and clamps nonsense", async () => {
    const { session } = await sessionRig();
    const { commands } = session.practice;
    commands.setBeats(3);
    commands.setSubdivision(2);
    commands.setSwing(66);
    expect(session.practice.getState().metronome).toMatchObject({ beatsPerBar: 3, subdivision: 2, swing: 66 });
    expect(session.practice.getState().metronome.levels).toEqual(["accent", "soft", "normal", "soft", "normal", "soft"]);
    commands.setTempo(9999);
    expect(session.practice.getState().tempo).toBe(400);
    commands.setTempo(Number.NaN);
    expect(session.practice.getState().tempo).toBe(400);
  });

  it("takes the tempo from taps", async () => {
    const { session } = await sessionRig();
    for (const t of [1000, 1600, 2200, 2800]) session.practice.commands.tap(t);
    expect(session.practice.getState().tempo).toBe(100);
  });

  it("a change while it runs keeps the bar and the beat, with no double click", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.start();
    r.world.seconds(5.1);
    const bar = practice.beat.get().bar;
    practice.commands.setTempo(60);
    expect(Math.abs(practice.beat.get().bar - bar)).toBeLessThanOrEqual(1);
    r.world.seconds(6);
    const live = r.sink.voices.filter((v) => v.event.voice === "click").map((v) => v.start);
    live.slice(1).forEach((t, i) => expect(t - (live[i] ?? 0)).toBeGreaterThan(0.4));
    expect(live.slice(-3).map((t, i, a) => (i === 0 ? 1 : t - (a[i - 1] ?? 0)))).toEqual([1, expect.closeTo(1, 6), expect.closeTo(1, 6)]);
    expect(practice.beat.get().bar).toBeGreaterThan(bar);
  });

  it("speeds up with the trainer, goes silent for bars, and stops by the timer", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.setTrainer({ step: 60, everyBars: 1, target: 240 });
    practice.commands.setSilentBars({ play: 1, mute: 1 });
    practice.commands.setTimer(6);
    practice.commands.start();
    r.world.seconds(2.5);
    expect(practice.beat.get().metronome).toMatchObject({ bpm: 180, silent: true });
    r.world.seconds(5);
    expect(practice.getState().metronome.running).toBe(false);
    expect(practice.beat.get().elapsedSeconds).toBe(6);
  });

  it("stops the player when it starts", async () => {
    const { session, world } = await sessionRig();
    must(session.explore.commands.sendToPractice());
    must(session.practice.commands.openInPlayer("exercise"));
    session.play.commands.play();
    world.seconds(0.5);
    session.practice.commands.start();
    expect(session.play.getState().transport?.playing).toBe(false);
  });
});

describe("practice: exercises", () => {
  it("previews the exercise on the lens in view and opens it in the player", async () => {
    const { session, events, world } = await sessionRig();
    const { practice } = session;
    practice.commands.setTempo(80);
    practice.commands.setExercise({ pattern: "groups-of-4", rhythm: "sixteenths" });
    const e = practice.getState().exercise;
    expect(e.summary).toMatchObject({ pattern: "groups-of-4", rhythm: "sixteenths", bpm: 80 });
    expect(e.preview?.ribbon.bars.length).toBeGreaterThan(0);
    must(practice.commands.openInPlayer("exercise"));
    expect(session.shell.getState().screen).toBe("play");
    const play = session.play.getState();
    expect(play).toMatchObject({ status: "ready", kind: "exercise", itemId: null, report: null, tracks: [] });
    expect(play.lens?.title).toBe("A minor pentatonic, box 1 (E shape)");
    expect(play.transport?.tempo).toBe(80);
    session.play.commands.play();
    world.seconds(2);
    expect(events().length).toBeGreaterThan(4);
  });

  it("follows Explore, and says when a pattern does not fit", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setLens({ type: "scale", scale: "dorian" }));
    expect(session.practice.getState().exercise.lensTitle).toMatch(/dorian/i);
    must(session.explore.commands.setIntervalFilter("1"));
    session.practice.commands.setExercise({ pattern: "thirds" });
    const e = session.practice.getState().exercise;
    expect(e.summary === null).toBe(e.error !== null);
  });

  it("saves an exercise that opens again from the library, with its tempo recorded", async () => {
    const { session, storage } = await sessionRig();
    session.practice.commands.setTempo(96);
    must(session.practice.commands.saveExercise("Morning run"));
    await session.flush();
    const again = await sessionRig({ storage });
    const row = again.session.library.getState().rows[0];
    expect(row).toMatchObject({ kind: "exercise", title: "Morning run" });
    must(await again.session.library.commands.openItem(row?.id ?? ""));
    expect(again.session.play.getState()).toMatchObject({ status: "ready", kind: "exercise", itemId: row?.id });
    expect(again.session.play.getState().transport?.tempo).toBe(96);
  });
});

describe("practice: strumming", () => {
  it("shows a pattern, sounds it with a moving slot, and opens it in the player", async () => {
    const { session, world, events } = await sessionRig();
    const { practice } = session;
    const [first, second] = practice.getState().strumming.patterns;
    expect(practice.getState().strumming.patternId).toBe(first?.id);
    must(practice.commands.setPattern(second?.id ?? ""));
    must(practice.commands.setStrumChord("Em"));
    expect(practice.getState().strumming).toMatchObject({ chordName: "Em", chord: { name: "Em" } });
    expect(practice.commands.setStrumChord("H!")).toMatchObject({ ok: false });
    expect(practice.getState().strumming.chordName).toBe("Em");
    practice.commands.toggleStrumPreview();
    world.seconds(3);
    expect(practice.getState().strumming.sounding).toBe(true);
    expect(events().filter((e) => e.voice === "guitar").length).toBeGreaterThan(5);
    expect(practice.beat.get().strumSlot).not.toBeNull();
    practice.commands.start();
    expect(practice.getState().strumming.sounding).toBe(false);
    practice.commands.stop();
    must(practice.commands.openInPlayer("strumming"));
    expect(session.play.getState().chordName).toBe("Em");
  });

  it("remembers which patterns you can play", async () => {
    const { session, storage } = await sessionRig();
    const id = session.practice.getState().strumming.patterns[2]?.id ?? "";
    session.practice.commands.toggleDone(id);
    await session.flush();
    const again = await sessionRig({ storage });
    const done = again.session.practice.getState().strumming.patterns.filter((p) => p.done);
    expect(done.map((p) => p.id)).toEqual([id]);
    expect(again.session.practice.getState().best).toEqual([]);
    again.session.practice.commands.toggleDone(id);
    expect(again.session.practice.getState().strumming.patterns.some((p) => p.done)).toBe(false);
  });
});

describe("practice: log", () => {
  it("adds minutes, keeps the streak, and takes today back", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    const log = () => r.session.practice.getState().log;
    must(commands.logSession(20, "Scales"));
    r.calendar.shift = DAY_MS;
    must(commands.logSession(10, "Scales"));
    must(commands.logSession(5, "Songs"));
    commands.setNextSessionNote("bar 12, slower");
    expect(log()).toMatchObject({ todayMinutes: 15, streak: 2, bestStreak: 2, nextNote: "bar 12, slower" });
    expect(log().focus).toEqual([
      { focus: "Scales", minutes: 30 },
      { focus: "Songs", minutes: 5 },
    ]);
    expect(log().heatmap.length).toBe(16 * 7);
    must(commands.undoToday());
    expect(log()).toMatchObject({ todayMinutes: 0, bestStreak: 1, focus: [{ focus: "Scales", minutes: 20 }] });
    expect(commands.undoToday()).toMatchObject({ ok: false });
    commands.setNextSessionNote("  ");
    expect(log().nextNote).toBeNull();
    expect(commands.logSession(0, "Scales")).toMatchObject({ ok: false });
    expect(commands.logSession(10, " ")).toMatchObject({ ok: false });
  });
});

describe("practice: links", () => {
  it("a link brings back the lens, exercise, pattern and tempo", async () => {
    const make = await sessionRig();
    const { commands } = make.session.practice;
    must(make.session.explore.commands.setLens({ type: "scale", scale: "dorian" }));
    commands.setTempo(133);
    commands.setExercise({ pattern: "thirds", direction: "down", legato: true });
    must(commands.setPattern(make.session.practice.getState().strumming.patterns[4]?.id ?? ""));
    const r = await commands.copyLink();
    must(r);
    const open = await sessionRig();
    must(open.session.practice.commands.openLink((r.link ?? "").split("/").at(-1) ?? ""));
    const [a, b] = [make.session.practice.getState(), open.session.practice.getState()];
    expect(b.tempo).toBe(133);
    expect(b.exercise).toEqual(a.exercise);
    expect(b.strumming.patternId).toBe(a.strumming.patternId);
  });
});

describe("practice: which field was refused", () => {
  it("says which input a refused session or chord was about, and shows it in the state until the next change", async () => {
    const { session } = await sessionRig();
    const { commands } = session.practice;
    expect(commands.logSession(0, "Scales")).toMatchObject({ ok: false, reason: "no-minutes", field: "minutes" });
    expect(session.practice.getState()).toMatchObject({ message: "Say how many minutes you practised.", messageField: "minutes" });
    expect(commands.logSession(10, " ")).toMatchObject({ ok: false, reason: "no-focus", field: "focus" });
    expect(session.practice.getState().messageField).toBe("focus");
    expect(commands.setStrumChord("H!")).toMatchObject({ ok: false, reason: "unknown-chord", field: "chord" });
    expect(session.practice.getState().messageField).toBe("chord");
    must(commands.setStrumChord("Am7"));
    expect(session.practice.getState()).toMatchObject({ message: null, messageField: null });
  });

  it("names no field for a refusal that is not about one input", async () => {
    const { session } = await sessionRig();
    const r = session.practice.commands.undoToday();
    expect(r).toMatchObject({ ok: false, reason: "nothing-today" });
    expect(r).not.toHaveProperty("field");
    expect(session.practice.getState().messageField).toBeNull();
  });
});
