import { describe, expect, it } from "vitest";
import type { ClickAudioEvent } from "@gt/contracts";
import type { PracticeState } from "../../src/session/types";
import { readShapes } from "../../src/session/shapes";
import { DAY_MS, must, sessionRig, type SessionRig } from "./rig";

const clicksOf = (r: SessionRig): { start: number; level: string }[] =>
  r.sink
    .handedOver()
    .filter((h) => h.event.voice === "click")
    .map((h) => ({ start: h.start, level: (h.event as ClickAudioEvent).level }));

describe("practice: metronome", () => {
  it("has the chosen sound to itself: the click under the strumming is the plain one", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    const ofMetronome = (): boolean[] => [...new Set(r.sink.schedules().filter((c) => c.events.some((e) => e.voice === "click")).map((c) => c.metronome === true))];
    commands.start("click");
    r.world.seconds(3);
    expect(ofMetronome()).toEqual([true]);
    commands.stop();
    r.sink.calls.length = 0;
    commands.start("strumming");
    r.world.seconds(3);
    expect(ofMetronome()).toEqual([false]);
  });

  it("clicks on the audio clock at the tempo, with the accents chosen, and shows where it is", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.start("click");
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
    // A beat that was made softer stays so with other beats in the bar and another division.
    commands.cycleAccent(0);
    const [first] = session.practice.getState().metronome.levels;
    expect(first).not.toBe("accent");
    commands.setBeats(4);
    commands.setSubdivision(1);
    expect(session.practice.getState().metronome.levels).toEqual([first, "normal", "normal", "normal"]);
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
    practice.commands.start("click");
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
    practice.commands.start("click");
    r.world.seconds(2.5);
    expect(practice.beat.get().metronome).toMatchObject({ bpm: 180, silent: true });
    expect(practice.beat.get().tempo).toBe(180);
    r.world.seconds(5);
    expect(practice.getState().metronome.running).toBe(false);
    expect(practice.beat.get().elapsedSeconds).toBe(6);
    // Remembered as fast as it was played, not as fast as it began.
    expect(practice.getState().hub.recent[0]?.tempo).toBe(240);
  });

  it("stops the player when it starts", async () => {
    const { session, world } = await sessionRig();
    must(session.practice.commands.openInPlayer());
    session.play.commands.play();
    world.seconds(0.5);
    session.practice.commands.start("click");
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
    must(practice.commands.openInPlayer());
    expect(session.shell.getState().screen).toBe("play");
    const play = session.play.getState();
    expect(play).toMatchObject({ status: "ready", kind: "exercise", itemId: null, report: null, tracks: [] });
    expect(play.lens?.title).toBe("A minor pentatonic, box 1 (E shape)");
    expect(play.transport?.tempo).toBe(80);
    session.play.commands.play();
    world.seconds(2);
    expect(events().length).toBeGreaterThan(4);
  });

  it("makes a playable exercise of a chord, an arpeggio or a triads lens that has one", async () => {
    for (const type of ["chord", "arpeggio", "triads"] as const) {
      for (const quality of ["maj", "m", "dim", "aug"] as const) {
        const { session } = await sessionRig();
        must(session.explore.commands.setLens({ type, quality }));
        const e = session.practice.getState().exercise;
        expect(e.error, `${type} ${quality}`).toBeNull();
        expect(e.summary?.noteCount, `${type} ${quality}`).toBeGreaterThan(2);
      }
    }
  });

  it("plays triads as a progression up the neck: a bar for each box, held as the box shows it, and on from a box that is pressed", async () => {
    const { session, world } = await sessionRig();
    const { explore, practice } = session;
    must(explore.commands.setLens({ type: "triads", root: { letter: "A", accidental: 0 }, quality: "maj" }));
    const boxes = explore.getState().triads?.shapes ?? [];
    expect(boxes.map((b) => b.label)).toEqual(["Root position", "First inversion", "Second inversion", "Root position"]);
    expect(practice.getState().drill).toMatchObject({ lapBars: 4, problem: null });
    // One box is looked at alone, and Start shows them all again.
    explore.commands.pickTriad(1);
    expect(explore.getState().markers.filter((m) => m.tier !== "dimmed").map((m) => `${String(m.string)}/${String(m.fret)}`).sort()).toEqual(["1/5", "2/5", "3/6"]);
    must(practice.commands.start("scale"));
    expect(explore.getState().triads?.picked).toBeNull();
    // At 80 bpm a bar lasts 3 s.
    world.seconds(4);
    expect(practice.frame.get()?.bar).toBe(1);
    practice.commands.playTriad(3);
    world.seconds(0.5);
    expect(practice.frame.get()?.bar).toBe(3);
    practice.commands.stop();
  });

  it("loops the change between two triads alone, until a triad of another change is pressed", async () => {
    const { session, world } = await sessionRig();
    const { explore, practice } = session;
    must(explore.commands.setLens({ type: "triads", root: { letter: "A", accidental: 0 }, quality: "maj" }));
    explore.commands.pairTriads(1);
    expect(explore.getState().triads?.pair).toBe(1);
    expect(explore.getState().markers.filter((m) => m.tier !== "dimmed")).toHaveLength(6);
    expect(practice.getState().drill.lapBars).toBe(2);
    must(practice.commands.start("scale"));
    const sounding = (): number[] => (practice.frame.get()?.markers ?? []).filter((m) => m.kind === "active").map((m) => m.fret);
    // The first inversion, the second, and the first again: at 80 bpm a bar lasts 3 s.
    world.seconds(1);
    expect(sounding()).toEqual(expect.arrayContaining([5, 6]));
    world.seconds(3);
    expect(sounding()).toEqual(expect.arrayContaining([9, 10]));
    world.seconds(3);
    expect(sounding()).toEqual(expect.arrayContaining([5, 6]));
    practice.commands.playTriad(2);
    world.seconds(0.5);
    expect([explore.getState().triads?.pair, practice.frame.get()?.bar]).toEqual([1, 1]);
    practice.commands.playTriad(3);
    world.seconds(0.5);
    expect([explore.getState().triads?.pair, practice.frame.get()?.bar]).toEqual([null, 3]);
    practice.commands.stop();
    // The last one has none after it, and all strings have no pairs.
    explore.commands.pairTriads(3);
    expect(explore.getState().triads?.pair).toBeNull();
    explore.commands.pairTriads(0);
    must(explore.commands.setStringSet("all"));
    expect(explore.getState().triads?.pair).toBeNull();
  });

  it("strums the chord on the neck in the shape that is picked, whatever its type, and goes on in another when that is picked", async () => {
    for (const quality of ["maj", "sus2", "6", "9", "mMaj7"] as const) {
      const { session, world } = await sessionRig();
      const { practice, explore } = session;
      must(explore.commands.setLens({ type: "chord", quality }));
      expect(practice.getState().exercise.error, quality).toBeNull();
      must(practice.commands.start("scale"));
      const held = (): string[] => {
        for (let i = 0; i < 30; i++) {
          world.advance(100);
          const active = practice.frame.get()?.markers.filter((m) => m.kind === "active") ?? [];
          if (active.length > 0) return active.map((m) => `${String(m.string)}/${String(m.fret)}`).sort();
        }
        return [];
      };
      const shape = (): string[] => explore.getState().markers.filter((m) => m.tier !== "dimmed").map((m) => `${String(m.string)}/${String(m.fret)}`).sort();
      expect(held(), quality).toEqual(shape());
      const first = shape();
      explore.commands.stepVoicing(1);
      expect(practice.getState().playing, quality).toBe("scale");
      expect(shape(), quality).not.toEqual(first);
      expect(held(), quality).toEqual(shape());
      practice.commands.stop();
    }
  });

  it("is made of the view on the neck, and says when a pattern does not fit", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setLens({ type: "scale", scale: "dorian" }));
    expect(session.practice.getState().exercise.lensTitle).toMatch(/dorian/i);
    must(session.explore.commands.setLens({ type: "intervals", degrees: ["1"] }));
    session.practice.commands.setExercise({ pattern: "thirds" });
    const e = session.practice.getState().exercise;
    expect(e.summary === null).toBe(e.error !== null);
  });

  it("saves an exercise that opens again from the library, with its tempo recorded", async () => {
    const { session, storage } = await sessionRig();
    session.practice.commands.setTempo(96);
    must(session.practice.commands.save("Morning run"));
    await session.flush();
    const again = await sessionRig({ storage });
    const row = again.session.library.getState().rows[0];
    expect(row).toMatchObject({ kind: "exercise", title: "Morning run" });
    must(await again.session.library.commands.openItem(row?.id ?? ""));
    expect(again.session.practice.getState()).toMatchObject({ topic: "scales", tempo: 96, kept: "saved" });
    expect(again.session.shell.getState().screen).toBe("practice");
  });
});

describe("practice: strumming", () => {
  it("strums a chord in the pattern of its own page, with a moving slot, and leaves the progressions theirs", async () => {
    const r = await sessionRig();
    const { practice, explore } = r.session;
    const pattern = (): string => practice.getState().strumming.patternId;
    practice.commands.openTopic("progressions");
    const progressions = pattern();
    practice.commands.openTopic("chords");
    must(explore.commands.setLens({ type: "chord", quality: "m" }));
    expect([progressions, pattern()]).toEqual(["S08", "S08"]);
    must(practice.commands.start("scale"));
    r.world.seconds(3);
    const other = practice.getState().strumming.patterns[8]?.id ?? "";
    must(practice.commands.setPattern(other));
    const slots = new Set<number | null>();
    for (let n = 0; n < 30; n++) {
      r.world.seconds(0.1);
      slots.add(practice.beat.get().strumSlot);
    }
    expect(practice.getState()).toMatchObject({ playing: "scale", strumming: { patternId: other } });
    expect(slots.size).toBeGreaterThan(5);
    practice.commands.stop();
    expect(practice.beat.get().strumSlot).toBeNull();
    practice.commands.openTopic("progressions");
    expect(pattern()).toBe(progressions);
    // It is there for the next visit.
    const again = (await sessionRig({ subjects: r.subjects })).session.practice;
    again.commands.openTopic("chords");
    expect(again.getState().strumming.patternId).toBe(other);
  });

  it("remembers which patterns you can play", async () => {
    const { session, storage } = await sessionRig();
    const id = session.practice.getState().strumming.patterns[2]?.id ?? "";
    session.practice.commands.toggleDone(id);
    await session.flush();
    const again = await sessionRig({ storage });
    const done = again.session.practice.getState().strumming.patterns.filter((p) => p.done);
    expect(done.map((p) => p.id)).toEqual([id]);
    again.session.practice.commands.toggleDone(id);
    expect(again.session.practice.getState().strumming.patterns.some((p) => p.done)).toBe(false);
  });
});

const note = (letter: "A" | "B" | "C" | "D" | "E" | "F" | "G"): { letter: typeof letter; accidental: 0 } => ({ letter, accidental: 0 });

/** The progression in a key, set up from the shell as a player would. */
async function strummed(tonic: "A" | "E" | "G", mode: "ionian" | "aeolian", preset: string): Promise<SessionRig> {
  const r = await sessionRig();
  must(r.session.practice.commands.changeDrill("strumming"));
  r.session.practice.commands.setStrumKey(note(tonic), mode);
  must(r.session.practice.commands.setStrumProgression(preset));
  return r;
}

const progressionOf = (r: Pick<SessionRig, "session">): NonNullable<PracticeState["strumming"]["progression"]> => {
  const { progression } = r.session.practice.getState().strumming;
  if (progression === null) throw new Error("no progression is strummed");
  return progression;
};

describe("practice: strumming a progression", () => {
  it("offers every preset, with the first chosen, and refuses one it does not know", async () => {
    const { session } = await sessionRig();
    const { presets, presetId } = progressionOf({ session });
    expect(presets.length).toBeGreaterThan(10);
    expect(presets.map((p) => p.value)).toContain("twelve-bar-blues");
    expect(presetId).toBe(presets[0]?.value);
    expect(session.practice.commands.setStrumProgression("nope")).toMatchObject({ ok: false, reason: "no-such-progression" });
    expect(progressionOf({ session }).presetId).toBe(presetId);
  });

  it("shows three-chord rock in G with the numerals of the key and a diagram for each chord", async () => {
    const r = await strummed("G", "ionian", "three-chord");
    const p = progressionOf(r);
    expect(p.keyLabel).toBe("G major");
    expect(p.title).toBe("Three-chord rock (I, IV, V) in G major");
    expect(p.chords.map((c) => [c.name, c.numeral, c.bars])).toEqual([["G", "I", 1], ["C", "IV", 1], ["D", "V", 1]]);
    expect(p.chords.every((c) => c.diagram?.name === c.name)).toBe(true);
    expect(p.error).toBeNull();
  });

  it("shows the twelve-bar blues in A, the minor blues in E and the Andalusian cadence in A minor", async () => {
    const blues = progressionOf(await strummed("A", "ionian", "twelve-bar-blues"));
    expect(blues.chords.map((c) => c.name).join(" ")).toBe("A7 A7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7");
    expect(blues.chords.map((c) => c.numeral).join(" ")).toBe("I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7");
    const minor = progressionOf(await strummed("E", "aeolian", "minor-blues"));
    expect(minor.chords.map((c) => c.name).join(" ")).toBe("Em7 Em7 Em7 Em7 Am7 Am7 Em7 Em7 C7 B7 Em7 B7");
    expect(minor.chords.map((c) => c.numeral).slice(8, 10)).toEqual(["bVI7", "V7"]);
    const cadence = progressionOf(await strummed("A", "aeolian", "andalusian"));
    expect(cadence.chords.map((c) => [c.name, c.numeral])).toEqual([["Am", "i"], ["G", "bVII"], ["F", "bVI"], ["E", "V"]]);
    for (const p of [blues, minor, cadence]) expect(p.chords.every((c) => c.diagram !== null)).toBe(true);
  });

  it("follows the key when it changes, and every preset can be played in every key and mode", { timeout: 60_000 }, async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.setStrumProgression("three-chord"));
    practice.commands.setStrumKey(note("E"), "ionian");
    expect(progressionOf(r).chords.map((c) => c.name)).toEqual(["E", "A", "B"]);
    const tonics = practice.getState().strumming.progression?.key.tonics.map((t) => t.note) ?? [];
    for (const mode of ["ionian", "aeolian"] as const) {
      for (const tonic of tonics) {
        practice.commands.setStrumKey(tonic, mode);
        const { presets } = progressionOf(r);
        for (const preset of presets) {
          must(practice.commands.setStrumProgression(preset.value));
          const p = progressionOf(r);
          expect(p.error, `${preset.label} in ${p.keyLabel}`).toBeNull();
          expect(p.chords.length, preset.label).toBeGreaterThan(1);
          expect(p.chords.every((c) => c.diagram !== null && c.numeral !== ""), `${preset.label} in ${p.keyLabel}`).toBe(true);
        }
      }
    }
  });

  it("sounds it in the pattern, looping, with the chord and the slot that sound", async () => {
    const r = await strummed("G", "ionian", "three-chord");
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.start("strumming");
    expect(practice.getState().strumming.sounding).toBe(true);
    const chords: (number | null)[] = [];
    const slots: (number | null)[] = [];
    for (let i = 0; i < 80; i++) {
      r.world.seconds(0.25);
      chords.push(practice.beat.get().strumChord);
      slots.push(practice.beat.get().strumSlot);
    }
    // Three bars of two seconds, 20 seconds: more than three rounds.
    const heard = chords.filter((c): c is number => c !== null);
    expect(new Set(heard)).toEqual(new Set([0, 1, 2]));
    const changes = heard.filter((c, i) => i > 0 && c !== heard[i - 1]);
    expect(changes.length).toBeGreaterThanOrEqual(8);
    heard.forEach((c, i) => i > 0 && expect(c === heard[i - 1] || c === ((heard[i - 1] ?? 0) + 1) % 3).toBe(true));
    expect(new Set(slots.filter((s) => s !== null)).size).toBeGreaterThan(3);
    const guitar = r.events().filter((e) => e.voice === "guitar");
    expect(guitar.length).toBeGreaterThan(30);
    practice.commands.stop();
    expect(practice.beat.get()).toMatchObject({ strumChord: null, strumSlot: null });
  });

  it("strums each chord's own notes, one bar each, in the order of the progression", async () => {
    const r = await strummed("G", "ionian", "three-chord");
    r.session.practice.commands.setTempo(120);
    r.session.practice.commands.start("strumming");
    r.world.seconds(7);
    const guitar = r.sink.handedOver().flatMap((h) => (h.event.voice === "guitar" ? [{ start: h.start, midi: h.event.midi }] : []));
    const pitches = (from: number, to: number): Set<number> => new Set(guitar.filter((h) => h.start >= from && h.start < to).map((h) => h.midi % 12));
    const first = guitar[0]?.start ?? 0;
    const g = pitches(first, first + 2);
    const c = pitches(first + 2, first + 4);
    const d = pitches(first + 4, first + 6);
    expect([...g].sort((a, b) => a - b)).toEqual([2, 7, 11]);
    expect(c.has(0) && c.has(4)).toBe(true);
    expect(d.has(2) && d.has(6)).toBe(true);
  });

  it("changes pattern, tempo and key under a sounding preview without stopping it", async () => {
    const r = await strummed("G", "ionian", "three-chord");
    const { practice } = r.session;
    practice.commands.start("strumming");
    r.world.seconds(3);
    must(practice.commands.setPattern(practice.getState().strumming.patterns[3]?.id ?? ""));
    practice.commands.setTempo(100);
    r.world.seconds(1);
    expect(practice.getState().strumming.sounding).toBe(true);
    practice.commands.setStrumKey(note("A"), "aeolian");
    r.world.seconds(3);
    expect(practice.getState().strumming.sounding).toBe(true);
    expect(progressionOf(r).chords.map((c) => c.name)).toEqual(["Am", "Dm", "Em"]);
    expect(practice.beat.get().strumChord).not.toBeNull();
    practice.commands.stop();
    expect(r.world.pending().intervals).toBeLessThan(2);
  });

  it("plays the open shape of each chord, wherever the hand was before", async () => {
    const r = await strummed("A", "aeolian", "three-chord");
    const shapes = progressionOf(r).chords.map((c) => [c.name, c.diagram?.baseFret, c.diagram?.open.length]);
    expect(shapes).toEqual([["Am", 1, 2], ["Dm", 1, 1], ["Em", 1, 4]]);
  });

  it("plays the chords as triads on three strings in a part of the neck, and goes on from the same place in other shapes", async () => {
    const r = await strummed("A", "aeolian", "twelve-bar-blues");
    const { practice } = r.session;
    const shape = (i: number): unknown => {
      const c = progressionOf(r).chords[i];
      const d = c?.diagram;
      return [c?.name, c?.triad, d?.dots.map((x) => [x.string, d.baseFret + x.row - 1]).sort()];
    };
    must(practice.commands.setProgressionShapes({ as: "triads", strings: [4, 3, 2], area: "middle" }));
    // Am as 7-5-5 and Dm as 7-7-6 on D, G and B, and the same shape wherever the chord comes again.
    expect(shape(0)).toEqual(["Am7", "Am", [[2, 5], [3, 5], [4, 7]]]);
    expect(shape(4)).toEqual(["Dm7", "Dm", [[2, 6], [3, 7], [4, 7]]]);
    expect(shape(6)).toEqual(shape(0));
    practice.commands.setTempo(120);
    practice.commands.start("strumming");
    r.world.seconds(9);
    expect(practice.beat.get().strumChord).toBe(4);
    must(practice.commands.setProgressionShapes({ area: "high" }));
    r.world.seconds(0.5);
    expect(practice.beat.get().strumChord).toBe(4);
    practice.commands.stop();
    // What sounds is what is shown: A, C and E and nothing else.
    must(practice.commands.setProgressionShapes({ area: "middle" }));
    practice.commands.goToChord(0);
    const before = r.sink.handedOver().length;
    practice.commands.start("strumming");
    r.world.seconds(1);
    const heard = r.sink.handedOver().slice(before).flatMap((h) => (h.event.voice === "guitar" ? [h.event.midi] : []));
    expect(new Set(heard)).toEqual(new Set([57, 60, 64]));
    // Full chords in the same place: the barre at the fifth fret. Strings the instrument does not have are refused.
    must(practice.commands.setProgressionShapes({ as: "full" }));
    expect(progressionOf(r).chords[0]).toMatchObject({ name: "Am7", triad: null, diagram: { baseFret: 5, open: [], muted: [] } });
    expect(practice.commands.setProgressionShapes({ strings: [8, 7, 6] })).toMatchObject({ ok: false });
  });

  it("starts from the chord that was chosen, goes round from there, and goes on from where it was stopped", async () => {
    const r = await strummed("A", "ionian", "twelve-bar-blues");
    const { practice } = r.session;
    practice.commands.setTempo(120);
    const heard = (seconds: number): (number | null)[] => {
      const out: (number | null)[] = [];
      for (let i = 0; i < seconds * 4; i++) {
        r.world.seconds(0.25);
        const at = practice.beat.get().strumChord;
        if (at !== null && at !== out.at(-1)) out.push(at);
      }
      return out;
    };
    practice.commands.start("strumming");
    r.world.seconds(3);
    // Pressed while it sounds: it goes there at once, and after the last chord comes the first.
    must(practice.commands.startProgressionAt(8));
    expect(practice.getState().playing).toBe("strumming");
    expect(progressionOf(r).startAt).toBe(8);
    expect(heard(11)).toEqual([8, 9, 10, 11, 0, 1]);
    // What sounds is the chord that is shown: E7 has a G sharp, A7 and D7 have none.
    practice.commands.stop();
    practice.commands.start("strumming");
    expect(heard(1.5)).toEqual([1]);
    practice.commands.stop();
    const before = r.sink.handedOver().length;
    must(practice.commands.startProgressionAt(8));
    r.world.seconds(1);
    const first = r.sink.handedOver().slice(before).flatMap((h) => (h.event.voice === "guitar" ? [h.event.midi % 12] : []));
    expect(first).toContain(8);
    // The library and the player get the progression from its first bar, and another progression starts from its own.
    expect(progressionOf(r).chords.map((c) => c.name).slice(0, 5)).toEqual(["A7", "A7", "A7", "A7", "D7"]);
    expect(practice.commands.startProgressionAt(12)).toMatchObject({ ok: false });
    must(practice.commands.setStrumProgression("three-chord"));
    expect(progressionOf(r).startAt).toBe(0);
  });

  it("opens in the player as a progression, in the pattern, at the tempo", async () => {
    const r = await strummed("A", "ionian", "twelve-bar-blues");
    const { practice, play } = r.session;
    practice.commands.setTempo(110);
    must(practice.commands.openInPlayer());
    expect(play.getState()).toMatchObject({ status: "ready", kind: "progression", itemId: null, chordName: "A7" });
    expect(play.getState().nowPlaying?.title).toBe("Twelve-bar blues in A major");
    expect(play.getState().nowPlaying?.barCount).toBe(12);
    expect(play.getState().transport?.tempo).toBe(110);
    play.commands.seekBar(5);
    expect(play.getState().chordName).toBe("D7");
  });

  it("opens in the player with every pattern, in a meter of three and of six too", async () => {
    const r = await strummed("G", "ionian", "three-chord");
    const { practice, play } = r.session;
    for (const p of practice.getState().strumming.patterns) {
      must(practice.commands.setPattern(p.id));
      must(practice.commands.openInPlayer());
      expect(play.getState().nowPlaying?.barCount, p.name).toBe(3);
    }
  });

  /** The pitch classes of the guitar notes handed to the sink from the `from`th event on. */
  const pitchClasses = (r: SessionRig, from: number): number[] =>
    [...new Set(r.events().slice(from).flatMap((e) => (e.voice === "guitar" ? [e.midi % 12] : [])))].sort((a, b) => a - b);
  /** I, IV and V of A major and of E major, and the first chord of E major alone. */
  const IN_A = [1, 2, 4, 6, 8, 9, 11];
  const IN_E = [1, 3, 4, 6, 8, 9, 11];
  const E_MAJOR = [4, 8, 11];

  it("restarts a sounding progression in the new key at once, from its first chord, and nothing unrelated restarts it", async () => {
    const r = await strummed("A", "ionian", "three-chord");
    const { practice, shell } = r.session;
    practice.commands.setTempo(120);
    practice.commands.start("strumming");
    r.world.seconds(10);
    expect(pitchClasses(r, 0)).toEqual(IN_A);
    let mark = r.events().length;
    practice.commands.setStrumKey(note("E"), "ionian");
    r.world.seconds(0.5);
    expect(practice.beat.get().strumChord).toBe(0);
    r.world.seconds(1);
    expect(pitchClasses(r, mark)).toEqual(E_MAJOR);
    r.world.seconds(10);
    expect(pitchClasses(r, mark)).toEqual(IN_E);
    const chord = practice.beat.get().strumChord;
    expect(chord).not.toBe(0);
    mark = r.events().length;
    shell.commands.setLabelMode("note", "scales");
    expect(practice.beat.get().strumChord).toBe(chord);
    r.world.seconds(10);
    expect(pitchClasses(r, mark)).toEqual(IN_E);
  });

  it("leaves the sound alone for the key it already has", async () => {
    const r = await strummed("A", "ionian", "three-chord");
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.start("strumming");
    r.world.seconds(3);
    expect(practice.beat.get().strumChord).toBe(1);
    const started = r.sink.voices.length;
    practice.commands.setStrumKey(note("A"), "ionian");
    expect(practice.beat.get().strumChord).toBe(1);
    expect(r.sink.voices.length).toBe(started);
  });

  it("is saved in the Library as a progression that opens again as it was", async () => {
    const r = await strummed("E", "aeolian", "andalusian");
    const { practice } = r.session;
    practice.commands.setTempo(100);
    must(practice.commands.save());
    await r.session.flush();
    const again = await sessionRig({ storage: r.storage });
    const row = again.session.library.getState().rows[0];
    expect(row).toMatchObject({ kind: "progression", title: "Andalusian cadence (i, bVII, bVI, V) in E minor" });
    must(await again.session.library.commands.openItem(row?.id ?? ""));
    expect(progressionOf(again)).toMatchObject({ presetId: "andalusian" });
    expect(progressionOf(again).chords[0]?.name).toBe("Em");
    expect(again.session.practice.getState().tempo).toBe(100);
    must(practice.commands.save("My cadence"));
    await r.session.flush();
    expect(r.session.library.getState().rows.map((x) => x.title)).toContain("My cadence");
  });

  it("is saved with its shapes, and is heard in them when it opens again", async () => {
    const r = await strummed("A", "aeolian", "three-chord");
    must(r.session.practice.commands.setProgressionShapes({ as: "triads", strings: [4, 3, 2], area: "middle" }));
    must(r.session.practice.commands.save());
    await r.session.flush();
    const again = await sessionRig({ storage: r.storage });
    must(await again.session.library.commands.openItem(again.session.library.getState().rows[0]?.id ?? ""));
    must(again.session.practice.commands.start("strumming"));
    again.world.seconds(1.5);
    const heard = again.sink.handedOver().flatMap((h) => (h.event.voice === "guitar" ? [h.event.midi] : []));
    // Am at the fifth fret on D, G and B, not the open chord.
    expect(new Set(heard)).toEqual(new Set([57, 60, 64]));
    // The choice is there the next time too.
    expect(readShapes(JSON.parse(JSON.stringify(progressionOf(r).shapes)))).toEqual({ as: "triads", strings: [4, 3, 2], area: "middle" });
  });
});

describe("practice: log", () => {
  it("adds minutes, keeps the streak, and goes back when a day is taken out", async () => {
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
    for (const e of r.session.practice.getState().history.filter((x) => x.date === r.session.practice.getState().today)) must(commands.deleteEntry(e.id));
    expect(log()).toMatchObject({ todayMinutes: 0, bestStreak: 1, focus: [{ focus: "Scales", minutes: 20 }] });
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

describe("practice: one Start for what the open tool is about", () => {
  const guitar = (r: SessionRig): { start: number; midi: number }[] => r.sink.handedOver().flatMap((h) => (h.event.voice === "guitar" ? [{ start: h.start, midi: h.event.midi }] : []));
  const click = (r: SessionRig): number[] => r.sink.handedOver().filter((h) => h.event.voice === "click").map((h) => h.start);
  const gaps = (times: readonly number[]): number[] => times.slice(1).map((t, i) => t - (times[i] ?? 0));

  it("starts the click drill, where the click is all there is to start", async () => {
    for (const tool of ["click"] as const) {
      const r = await sessionRig();
      must(r.session.practice.commands.start(tool));
      r.world.seconds(2);
      expect(r.session.practice.getState()).toMatchObject({ playing: "click" });
      expect(r.session.practice.getState().metronome.running).toBe(true);
      expect(click(r).length).toBeGreaterThan(2);
      expect(guitar(r)).toHaveLength(0);
    }
  });

  it("strums on Progressions, and Stop stops it", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("strumming"));
    r.world.seconds(3);
    expect(practice.getState()).toMatchObject({ playing: "strumming" });
    expect(practice.getState().strumming.sounding).toBe(true);
    expect(guitar(r).length).toBeGreaterThan(5);
    expect(practice.beat.get().strumSlot).not.toBeNull();
    practice.commands.stop();
    expect(practice.getState().playing).toBeNull();
    expect(practice.getState().strumming.sounding).toBe(false);
    expect(r.world.pending().intervals).toBeLessThan(2);
  });

  it("strums every chord of the progression", async () => {
    const r = await strummed("A", "ionian", "twelve-bar-blues");
    r.session.practice.commands.setTempo(240);
    must(r.session.practice.commands.start("strumming"));
    r.world.seconds(6);
    expect(r.session.practice.beat.get().strumChord).not.toBeNull();
    expect(new Set(guitar(r).map((g) => g.midi % 12)).size).toBeGreaterThan(3);
  });

  it("plays the exercise on Exercises, with its click, and Stop stops all of it", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    must(practice.commands.start("scale"));
    r.world.seconds(4);
    expect(practice.getState()).toMatchObject({ playing: "scale" });
    expect(guitar(r).length).toBeGreaterThan(6);
    const beats = click(r);
    expect(beats.length).toBeGreaterThan(4);
    gaps(beats.slice(0, 6)).forEach((g) => expect(g).toBeCloseTo(0.5, 6));
    practice.commands.stop();
    expect(practice.getState().playing).toBeNull();
    const after = r.sink.handedOver().length;
    r.world.seconds(3);
    expect(r.sink.handedOver().length).toBe(after);
    expect(r.world.pending().intervals).toBeLessThan(2);
  });

  it("plays the exercise round and round, the same notes each time", async () => {
    const r = await sessionRig();
    r.session.practice.commands.setTempo(240);
    must(r.session.practice.commands.start("scale"));
    r.world.seconds(12);
    const notes = guitar(r).map((g) => g.midi);
    const bars = r.session.practice.getState().exercise.summary?.noteCount ?? 0;
    expect(bars).toBeGreaterThan(8);
    expect(notes.length).toBeGreaterThan(bars * 1.5);
    expect(notes.slice(0, bars)).toEqual(notes.slice(bars, bars * 2));
  });

  it("sounds one thing at a time: what starts stops what was sounding, and the player", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("click"));
    must(practice.commands.start("strumming"));
    expect(practice.getState()).toMatchObject({ playing: "strumming" });
    expect(practice.getState().metronome.running).toBe(false);
    must(practice.commands.start("scale"));
    expect(practice.getState()).toMatchObject({ playing: "scale" });
    expect(practice.getState().strumming.sounding).toBe(false);
    must(practice.commands.start("click"));
    expect(practice.getState().playing).toBe("click");
    r.world.seconds(1);
    must(practice.commands.changeDrill("scale"));
    must(practice.commands.openInPlayer());
    r.session.play.commands.play();
    r.world.seconds(0.5);
    must(practice.commands.start("scale"));
    expect(r.session.play.getState().transport?.playing).toBe(false);
  });

  it("says why an exercise that cannot be made does not start, and plays nothing", async () => {
    const r = await sessionRig();
    must(r.session.explore.commands.setLens({ type: "intervals", degrees: ["b3", "5"] }));
    const refused = r.session.practice.commands.start("scale");
    expect(refused).toMatchObject({ ok: false });
    expect(r.session.practice.getState()).toMatchObject({ playing: null });
    expect(r.session.practice.getState().message).toMatch(/Choose one under Show/);
    r.world.seconds(2);
    expect(r.sink.handedOver()).toHaveLength(0);
  });

  it("takes the tempo for whatever plays, and a change of it keeps the exercise going without a double note", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(60);
    must(practice.commands.start("scale"));
    r.world.seconds(5);
    gaps(click(r).slice(0, 4)).forEach((g) => expect(g).toBeCloseTo(1, 6));
    expect(practice.beat.get().tempo).toBe(60);
    practice.commands.setTempo(120);
    expect(practice.getState().playing).toBe("scale");
    r.world.seconds(6);
    expect(practice.beat.get().tempo).toBe(120);
    const late = gaps(click(r).slice(-5));
    late.forEach((g) => expect(g).toBeCloseTo(0.5, 6));
    const starts = guitar(r).map((g) => g.start);
    gaps(starts).forEach((g) => expect(g).toBeGreaterThan(0.01));
  });

  it.each(["scale", "strumming", "keys"] as const)("shows the count of the count-in before %s, and none once it plays", async (kind) => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(60);
    practice.commands.setCountIn(true);
    must(practice.commands.start(kind));
    const seen: (number | null)[] = [];
    for (let i = 0; i < 24; i++) {
      r.world.seconds(0.25);
      const { counting } = practice.beat.get();
      if (counting !== seen.at(-1)) seen.push(counting);
    }
    expect(seen).toEqual([1, 2, 3, 4, null]);
    practice.commands.stop();
    expect(practice.beat.get().counting).toBeNull();
  });

  it("speeds up the exercise with the trainer, a step every so many bars", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.setTrainer({ step: 30, everyBars: 1, target: 180 });
    must(practice.commands.start("scale"));
    const seen: number[] = [];
    for (let i = 0; i < 24; i++) {
      r.world.seconds(1);
      seen.push(practice.beat.get().tempo);
    }
    expect(seen[0]).toBe(120);
    expect(Math.max(...seen)).toBe(180);
    seen.forEach((t, i) => i > 0 && expect(t).toBeGreaterThanOrEqual(seen[i - 1] ?? 0));
    expect(new Set(seen)).toEqual(new Set([120, 150, 180]));
    const beats = click(r);
    expect(gaps(beats.slice(0, 4))[0]).toBeCloseTo(0.5, 6);
    expect(gaps(beats.slice(-4)).at(-1)).toBeCloseTo(60 / 180, 6);
  });

  it("speeds up the strumming with the trainer as well, and brings the slowest back on a new start", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.setTrainer({ step: 30, everyBars: 1, target: 180 });
    must(practice.commands.start("strumming"));
    const seen: number[] = [];
    for (let i = 0; i < 16; i++) {
      r.world.seconds(1);
      seen.push(practice.beat.get().tempo);
    }
    expect(seen[0]).toBe(120);
    expect(Math.max(...seen)).toBe(180);
    expect(practice.getState().reached).toBeNull();
    practice.commands.stop();
    expect(practice.getState().reached).toBe(180);
    must(practice.commands.start("strumming"));
    r.world.seconds(0.5);
    expect(practice.beat.get().tempo).toBe(120);
  });

  it("counts in before the exercise and the strumming when the app is set to", async () => {
    for (const tool of ["scale", "strumming"] as const) {
      const r = await sessionRig();
      r.session.play.commands.setCountIn(1);
      r.session.practice.commands.setTempo(120);
      must(r.session.practice.commands.start(tool));
      r.world.seconds(5);
      const first = guitar(r)[0]?.start ?? Infinity;
      const clicks = click(r);
      // A bar of four clicks at half a second comes first, and nothing else is heard in it.
      expect(clicks.filter((c) => c < first - 0.01).length, tool).toBeGreaterThanOrEqual(4);
      expect(first - (clicks[0] ?? 0), tool).toBeCloseTo(2, 1);
    }
  });

  it("counts in before every pass of the exercise, again from its start at a new tempo, and not any more once it is off", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setClick(false);
    practice.commands.setCountIn(true);
    practice.commands.setTempo(120);
    must(practice.commands.start("scale"));
    const body = practice.getState().drill.lapBars * 2;
    const pass = body + 2;
    r.world.seconds(pass + 1.6);
    const clicks = click(r);
    expect(clicks.length).toBe(8);
    expect((clicks[4] ?? 0) - (clicks[0] ?? 0)).toBeCloseTo(pass, 6);
    expect(practice.frame.get()?.place).toBe("count-in");
    // A faster tempo inside the count-in: four new clicks at it, then the first bar.
    const from = r.world.now();
    practice.commands.setTempo(240);
    r.world.seconds(1.5);
    const again = click(r).filter((t) => t > from);
    expect(again.length).toBe(4);
    expect(gaps(again)[0]).toBeCloseTo(0.25, 6);
    expect(guitar(r).filter((g) => g.start > from)[0]?.start ?? 0).toBeCloseTo((again[0] ?? 0) + 1, 6);
    practice.commands.setCountIn(false);
    r.world.seconds(pass);
    expect(click(r).filter((t) => t > from).length).toBe(4);
  });

  it("counts in again when the tempo changes inside the count-in of a strumming", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setClick(false);
    practice.commands.setCountIn(true);
    practice.commands.setTempo(120);
    must(practice.commands.start("strumming"));
    r.world.seconds(1.2);
    const from = r.world.now();
    practice.commands.setTempo(240);
    r.world.seconds(2);
    const again = click(r).filter((t) => t > from);
    expect(again.length).toBe(4);
    expect(guitar(r)[0]?.start ?? 0).toBeCloseTo((again[0] ?? 0) + 1, 1);
  });

  it("is something meant to sound for the shell when it is the strumming or the exercise", async () => {
    for (const tool of ["strumming", "scale"] as const) {
      const r = await sessionRig();
      r.sound.set(false);
      must(r.session.practice.commands.start(tool));
      r.world.seconds(2);
      expect(r.session.shell.getState().sound, tool).toBe("locked");
    }
  });

  it("goes silent when the app leaves Practice", async () => {
    for (const tool of ["strumming", "scale"] as const) {
      const r = await sessionRig();
      r.session.enterScreen("practice");
      must(r.session.practice.commands.start(tool));
      r.world.seconds(1);
      r.session.enterScreen("library");
      expect(r.session.practice.getState().playing, tool).toBeNull();
    }
  });
});

describe("practice: the exercise on the neck", () => {
  it("has the exercise as a picture at rest, the first bars with nothing sounding, and no sound made to draw it", async () => {
    const r = await sessionRig();
    const frame = r.session.practice.frame.get();
    expect(frame).not.toBeNull();
    expect(frame?.neck.strings).toBe(6);
    expect(frame?.markers.length).toBeGreaterThan(0);
    expect(frame?.markers.some((m) => m.kind === "active")).toBe(false);
    expect(frame?.tick).toBe(0);
    expect(frame?.nowMs).toBeUndefined();
    expect(frame?.ribbon.bars.length).toBeGreaterThan(0);
    expect(frame?.span.startTick).toBe(0);
    expect(r.sink.handedOver()).toHaveLength(0);
    expect(r.world.pending().intervals).toBe(0);
    // The same picture again while nothing changed.
    expect(r.session.practice.frame.get()).toBe(frame);
  });

  it("says what the colors stand for, and every note that sounds has a finger's color when it says fingers", async () => {
    const r = await sessionRig();
    const { practice, play } = r.session;
    must(r.session.explore.commands.setPositionSystem("diagonal"));
    expect(practice.getState().neckColors).toBe("finger");
    must(practice.commands.start("scale"));
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      r.world.advance(100);
      for (const m of practice.frame.get()?.markers ?? []) if (m.kind === "active") seen.add(m.colorKey.split(":")[0] ?? "");
    }
    expect([...seen]).toEqual(["finger"]);
    play.commands.setColorBy("role");
    expect(practice.getState().neckColors).toBe("role");
  });

  it("follows the view on the neck, and says nothing for one that cannot be made", async () => {
    const r = await sessionRig();
    const a = r.session.practice.frame.get();
    let told = 0;
    r.session.practice.frame.subscribe(() => told++);
    must(r.session.explore.commands.setLens({ type: "intervals", degrees: ["b3", "5"] }));
    expect(r.session.practice.frame.get()).toBeNull();
    must(r.session.explore.commands.setLens({ type: "scale", scale: "dorian" }));
    const b = r.session.practice.frame.get();
    expect(b).not.toBeNull();
    expect(b).not.toBe(a);
    expect(told).toBeGreaterThan(0);
  });

  it("moves the picture with the exercise as it plays: the notes sound on the neck, the tab follows, the neck stays one object", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    must(practice.commands.start("scale"));
    const before = practice.frame.get();
    let told = 0;
    practice.frame.subscribe(() => told++);
    const lit = new Set<number>();
    const ticks: number[] = [];
    for (let i = 0; i < 40; i++) {
      r.world.advance(100);
      const f = practice.frame.get();
      ticks.push(f?.tick ?? -1);
      for (const m of f?.markers ?? []) if (m.kind === "active" && m.eventId !== undefined) lit.add(m.eventId as unknown as number);
    }
    const now = practice.frame.get();
    expect(told).toBeGreaterThan(100);
    expect(lit.size).toBeGreaterThan(4);
    expect(now?.nowMs).toBeDefined();
    expect(now?.tick).toBeGreaterThan(0);
    expect(now?.neck).toBe(before?.neck);
    expect(now?.ribbon.bars).toBeDefined();
    expect(now?.ribbon.playheadX).toBeGreaterThanOrEqual(0);
    expect(new Set(ticks).size).toBeGreaterThan(10);
  });

  it("comes back to rest on Stop, and does not tell the neck again for every frame once at rest", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("scale"));
    r.world.seconds(2);
    practice.commands.stop();
    r.world.seconds(1);
    const rest = practice.frame.get();
    expect(rest?.tick).toBe(0);
    expect(rest?.nowMs).toBeUndefined();
    expect(rest?.markers.some((m) => m.kind === "active")).toBe(false);
    let told = 0;
    practice.frame.subscribe(() => told++);
    r.world.seconds(2);
    expect(told).toBe(0);
  });

  it("goes round with the exercise: the cut counts up each time it returns to its first bar", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(240);
    must(practice.commands.start("scale"));
    r.world.seconds(0.5);
    const first = practice.frame.get()?.cut ?? 0;
    r.world.seconds(12);
    expect(practice.frame.get()?.cut).toBeGreaterThan(first);
  });

  it("draws the exercise further on in the same time at a faster tempo", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(60);
    must(practice.commands.start("scale"));
    r.world.seconds(2);
    const slow = practice.frame.get()?.tick ?? 0;
    practice.commands.stop();
    practice.commands.setTempo(240);
    must(practice.commands.start("scale"));
    r.world.seconds(2);
    expect(practice.frame.get()?.tick ?? 0).toBeGreaterThan(slow);
  });

  it("counts in first when the app is set to: nothing is lit, the place says so", async () => {
    const r = await sessionRig();
    r.session.play.commands.setCountIn(1);
    r.session.practice.commands.setTempo(120);
    must(r.session.practice.commands.start("scale"));
    r.world.advance(700);
    const f = r.session.practice.frame.get();
    expect(f?.place).toBe("count-in");
    expect(f?.markers.some((m) => m.kind === "active")).toBe(false);
  });
});

describe("practice: which field was refused", () => {
  it("says which input a refused session was about, and shows it in the state until the next change", async () => {
    const { session } = await sessionRig();
    const { commands } = session.practice;
    expect(commands.logSession(0, "Scales")).toMatchObject({ ok: false, reason: "no-minutes", field: "minutes" });
    expect(session.practice.getState()).toMatchObject({ message: "Say how many minutes you practiced.", messageField: "minutes" });
    expect(commands.logSession(10, " ")).toMatchObject({ ok: false, reason: "no-focus", field: "focus" });
    expect(session.practice.getState().messageField).toBe("focus");
    must(commands.setPattern("S03"));
    expect(session.practice.getState()).toMatchObject({ message: null, messageField: null });
  });

  it("names no field for a refusal that is not about one input", async () => {
    const { session } = await sessionRig();
    const r = session.practice.commands.logSession(10, "Scales", "2027-01-01");
    expect(r).toMatchObject({ ok: false, reason: "no-day" });
    expect(r).not.toHaveProperty("field");
    expect(session.practice.getState().messageField).toBeNull();
  });
});
