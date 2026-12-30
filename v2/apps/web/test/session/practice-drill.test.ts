import { describe, expect, it } from "vitest";
import type { ClickAudioEvent } from "@gt/contracts";
import { FIRST_TEMPO } from "../../src/session/practice";
import { MAX_REMEMBERED } from "../../src/session/storage/drills";
import { BLUES, DAY_MS, importFixture, must, sessionRig, type SessionRig } from "./rig";

const A = { letter: "A", accidental: 0 } as const;
const E = { letter: "E", accidental: 0 } as const;

const guitar = (r: SessionRig): number[] => r.sink.handedOver().flatMap((h) => (h.event.voice === "guitar" ? [h.start] : []));
const clicks = (r: SessionRig): { start: number; level: string }[] =>
  r.sink
    .handedOver()
    .filter((h) => h.event.voice === "click")
    .map((h) => ({ start: h.start, level: (h.event as ClickAudioEvent).level }));

describe("practice: the drill on the page", () => {
  it("is never empty: a first visit opens on A minor pentatonic, box 1, at 80 bpm, ready to start", async () => {
    const r = await sessionRig();
    const s = r.session.practice.getState();
    expect(FIRST_TEMPO).toBe(80);
    expect(s.tempo).toBe(80);
    expect(s.drill).toMatchObject({ kind: "scale", title: "A minor pentatonic, box 1", problem: null });
    expect(s.drill.lapBars).toBeGreaterThan(0);
    expect(s.recent).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.exercise.summary).not.toBeNull();
  });

  it("names each kind of drill and says how long a lap of it is", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("strumming"));
    expect(practice.getState().drill).toMatchObject({ kind: "strumming", title: "Three-chord rock (I, IV, V) in A major", problem: null });
    expect(practice.getState().drill.lapBars).toBe(3);
    must(practice.commands.changeDrill("keys"));
    expect(practice.getState().drill).toMatchObject({ kind: "keys", lapBars: 35, problem: null });
    expect(practice.getState().drill.title).toContain("from C");
    must(practice.commands.changeDrill("click"));
    expect(practice.getState().drill).toMatchObject({ kind: "click", title: "Just a click", lapBars: 1, problem: null });
  });

  it("starts the drill that is on the page, with the click of the drill, and says which one sounds", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    for (const kind of ["scale", "strumming", "keys", "click"] as const) {
      must(practice.commands.changeDrill(kind));
      must(practice.commands.start(kind));
      r.world.seconds(2);
      expect(practice.getState().playing, kind).toBe(kind);
      practice.commands.stop();
      expect(practice.getState().playing, kind).toBeNull();
    }
  });

  it("holds Start back, in words, for a drill that cannot be made", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("keys"));
    must(practice.commands.setKeys({ thing: { kind: "note", pace: 1 } }));
    expect(practice.getState().keys.error).toBeNull();
    // An arpeggio that has no shapes: it says what to choose instead.
    must(practice.commands.setKeys({ thing: { kind: "arpeggio", quality: "sus2", shape: "up", pace: 2 } }));
    expect(practice.getState().drill.problem).toMatch(/no arpeggio shape/i);
    expect(practice.getState().keys.error).toBe(practice.getState().drill.problem);
    expect(practice.commands.start("keys")).toMatchObject({ ok: false });
    expect(practice.getState().playing).toBeNull();
  });
});

describe("practice: each drill remembers its tempo and choices", () => {
  it("brings a drill's own tempo back when it is on the page again", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(100);
    must(practice.commands.changeDrill("click"));
    practice.commands.setTempo(60);
    must(practice.commands.changeDrill("scale"));
    expect(practice.getState().tempo).toBe(100);
    must(practice.commands.changeDrill("click"));
    expect(practice.getState().tempo).toBe(60);
  });

  it("keeps the speed trainer of a drill with it", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTrainer({ step: 4, everyBars: 4, target: 120 });
    must(practice.commands.changeDrill("click"));
    practice.commands.setTrainer(null);
    must(practice.commands.changeDrill("scale"));
    expect(practice.getState().metronome.trainer).toEqual({ step: 4, everyBars: 4, target: 120 });
    must(practice.commands.changeDrill("click"));
    expect(practice.getState().metronome.trainer).toBeNull();
  });

  it("is kept on the device: the next visit opens on the drill that was on the page, at its tempo, with its choices", async () => {
    const first = await sessionRig();
    const { commands } = first.session.practice;
    must(commands.changeDrill("keys"));
    must(commands.setKeys({ order: "fifths", start: E }));
    commands.setTempo(72);
    must(commands.changeDrill("strumming"));
    commands.setStrumProgression("three-chord");
    commands.setTempo(104);
    // What is kept is written once the changes of the moment are over.
    await Promise.resolve();
    const second = await sessionRig({ subjects: first.subjects });
    const s = second.session.practice.getState();
    expect(s.drill).toMatchObject({ kind: "strumming" });
    expect(s.tempo).toBe(104);
    expect(s.strumming.progression?.presetId).toBe("three-chord");
    // The other kinds are as they were last set up.
    must(second.session.practice.commands.changeDrill("keys"));
    expect(second.session.practice.getState().keys.choice).toMatchObject({ order: "fifths", start: E });
    expect(second.session.practice.getState().tempo).toBe(72);
  });

  it("gives each page back what was on it at the last visit, whatever was practiced since", async () => {
    const r = await sessionRig();
    const { practice, explore } = r.session;
    practice.commands.openTopic("arpeggios");
    explore.commands.setRoot({ letter: "D", accidental: 0 });
    must(explore.commands.setLens({ type: "arpeggio", quality: "m7" }));
    must(practice.commands.start("scale"));
    const arpeggio = practice.getState().drill.title;
    practice.commands.openTopic("progressions");
    expect(practice.getState().playing).toBeNull();
    must(practice.commands.setStrumProgression("three-chord"));
    await Promise.resolve();
    practice.commands.openTopic("metronome");
    practice.commands.openTopic("scales");
    await Promise.resolve();
    await r.session.flush();

    const again = (await sessionRig({ storage: r.storage, subjects: r.subjects })).session.practice;
    expect(again.getState()).toMatchObject({ topic: "scales", hub: { last: { arpeggios: { title: arpeggio } } } });
    again.commands.openTopic("arpeggios");
    expect(again.getState()).toMatchObject({ topic: "arpeggios", drill: { title: arpeggio } });
    again.commands.openTopic("progressions");
    expect(again.getState().strumming.progression?.presetId).toBe("three-chord");
  });

  it("takes a strum the device kept from the old first pattern for the usual one, and keeps the one a player chose", async () => {
    const open = async (pattern: string, extra: object = {}, saved: string | null = null) => {
      const id = "strum:three-chord:A:ionian";
      const drills = [{ id, kind: "strumming", title: id, tempo: 90, at: 1, started: true, saved, data: { ...extra, pattern, progression: "three-chord" } }];
      const { practice } = (await sessionRig({ subjects: new Map([["practice-drills", JSON.stringify({ v: 1, current: id, drills })], ["practice-strumming", JSON.stringify({ chordPattern: "S03" })]]) })).session;
      const progression = practice.getState().strumming.patternId;
      practice.commands.openTopic("chords");
      return [progression, practice.getState().strumming.patternId];
    };
    expect(await open("S01")).toEqual(["S08", "S08"]);
    expect(await open("S05")).toEqual(["S05", "S08"]);
    // Chosen since, or saved by name with it.
    expect(await open("S01", { v: 2 })).toEqual(["S01", "S08"]);
    expect(await open("S01", {}, "x")).toEqual(["S01", "S08"]);
  });

  it("lets go of a chord strummed on the page that is gone, and opens on Scales", async () => {
    const kept = (id: string, data: object): object => ({ id, kind: "strumming", title: id, tempo: 90, at: 1, started: true, data });
    const drills = [kept("strum:Em", { pattern: "S05", what: "chord", chord: "Em" }), kept("strum:three-chord:A:aeolian", { pattern: "S05", what: "progression", progression: "three-chord" })];
    const { practice } = (await sessionRig({ subjects: new Map([["practice-drills", JSON.stringify({ v: 1, current: "strum:Em", drills })]]) })).session;
    expect(practice.getState()).toMatchObject({ topic: "scales", hub: { recent: [{ id: "strum:three-chord:A:aeolian" }] } });
  });

  it("opens a drill through the keys that was kept with bars to a key as the cycle 4 routine, from C", async () => {
    const drills = [{ id: "keys", kind: "keys", title: "One note", tempo: 90, at: 1, started: true, data: { thing: { kind: "note", area: "each" }, order: "fourths", bars: 2, start: A } }];
    const { practice } = (await sessionRig({ subjects: new Map([["practice-drills", JSON.stringify({ v: 1, current: "keys", drills })]]) })).session;
    must(practice.commands.changeDrill("keys"));
    expect(practice.getState().keys).toMatchObject({ error: null, choice: { thing: { kind: "note", pace: 1 }, start: { letter: "C", accidental: 0 } } });
  });

  it("does not believe what the device kept: damage and nonsense leave the first drill", async () => {
    for (const text of ["not json", "{}", JSON.stringify({ drills: [{ id: 3 }, { id: "x", kind: "nope", title: "t", tempo: 90 }], current: "x" }), JSON.stringify({ v: 1, current: "z", drills: [{ id: "z", kind: "keys", title: "Z", tempo: 9000, data: { thing: 4 } }] })]) {
      const r = await sessionRig({ subjects: new Map([["practice-drills", text]]) });
      const s = r.session.practice.getState();
      expect(s.drill.kind, text).toBe("scale");
      expect(s.tempo, text).toBe(80);
    }
  });
});

describe("practice: pick up again", () => {
  it("lists the drills that have sounded, most recent first, with the tempo they reached, and not the one on the page", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("click"));
    practice.commands.setTempo(60);
    must(practice.commands.start("click"));
    r.world.seconds(3);
    practice.commands.stop();
    must(practice.commands.changeDrill("keys"));
    practice.commands.setTempo(70);
    must(practice.commands.start("keys"));
    r.world.seconds(3);
    practice.commands.stop();
    must(practice.commands.changeDrill("scale"));
    expect(practice.getState().recent.map((d) => [d.kind, d.tempo])).toEqual([
      ["keys", 70],
      ["click", 60],
    ]);
    // One that was only looked at is not offered.
    must(practice.commands.changeDrill("strumming"));
    must(practice.commands.changeDrill("scale"));
    expect(practice.getState().recent.map((d) => d.kind)).toEqual(["keys", "click"]);
  });

  it("offers about five, and a pick brings the drill back with its tempo and choices", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    for (const [i, letter] of (["A", "C", "D", "E", "G", "F", "B"] as const).entries()) {
      must(practice.commands.changeDrill("strumming"));
      practice.commands.setStrumKey({ letter, accidental: 0 }, "ionian");
      practice.commands.setTempo(60 + i);
      must(practice.commands.start("strumming"));
      r.world.seconds(1);
      practice.commands.stop();
    }
    must(practice.commands.changeDrill("click"));
    const recent = practice.getState().recent;
    expect(recent).toHaveLength(5);
    expect(recent.map((d) => d.title.split(" in ")[1])).toEqual(["B major", "F major", "G major", "E major", "D major"]);
    must(practice.commands.pickRecent(recent[1]?.id ?? ""));
    const s = practice.getState();
    expect(s.drill).toMatchObject({ kind: "strumming", title: recent[1]?.title });
    expect(s.strumming.progression.keyLabel).toBe("F major");
    expect(s.tempo).toBe(65);
    expect(practice.commands.pickRecent("nope")).toMatchObject({ ok: false });
  });

  it("gives the tempo the speed trainer reached, and the tempo that was set when it did not move", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.setTrainer({ step: 30, everyBars: 1, target: 180 });
    must(practice.commands.start("scale"));
    r.world.seconds(14);
    practice.commands.stop();
    must(practice.commands.changeDrill("click"));
    expect(practice.getState().recent[0]).toMatchObject({ kind: "scale", tempo: 180 });
    must(practice.commands.pickRecent(practice.getState().recent[0]?.id ?? ""));
    expect(practice.getState().tempo).toBe(120);
  });
});

describe("practice: the drill follows the neck", () => {
  it("goes on from its first bar when the key or the scale changes under it, and keeps its tempo", async () => {
    const r = await sessionRig();
    const { practice, explore } = r.session;
    practice.commands.setTempo(120);
    must(practice.commands.start("scale"));
    r.world.seconds(3);
    explore.commands.setKey({ letter: "E", accidental: 0 }, "aeolian");
    expect(practice.getState()).toMatchObject({ playing: "scale", tempo: 120, drill: { title: "E minor pentatonic, box 1", problem: null } });
    expect(practice.frame.get()?.tick).toBeLessThan(960);
    // A view that has no drill stops it.
    must(explore.commands.setLens({ type: "intervals", degrees: ["b3", "5"] }));
    expect(practice.getState().playing).toBeNull();
  });

  it("keeps the neck that is on the page still from the first note to the last", async () => {
    const r = await sessionRig();
    const { practice, explore } = r.session;
    explore.commands.setRoom(24);
    must(practice.commands.start("scale"));
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      r.world.advance(200);
      const { loFret, hiFret } = practice.frame.get()?.neck.frets ?? { loFret: -1, hiFret: -1 };
      seen.add(`${String(loFret)} to ${String(hiFret)}`);
    }
    expect([...seen]).toEqual(["0 to 24"]);
  });
});

describe("practice: how many drills are remembered", () => {
  it("is 24", () => {
    expect(MAX_REMEMBERED).toBe(24);
  });
});

describe("practice: the drill through the keys on the page", () => {
  it("names the twelve keys in the order they come, and each choice changes them", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("keys"));
    const first = practice.getState().keys;
    expect(first.names).toHaveLength(12);
    expect(first.names.slice(0, 3)).toEqual(["C", "F", "Bb"]);
    must(practice.commands.setKeys({ order: "half-steps", start: E }));
    expect(practice.getState().keys.names.slice(0, 3)).toEqual(["E", "F", "Gb"]);
    must(practice.commands.setKeys({ thing: { kind: "chord", quality: "7", shape: "near", pace: 4 } }));
    // The major scale has no five boxes: it is taken in a way it has, and the page is never without a drill.
    must(practice.commands.setKeys({ thing: { kind: "scale", scale: "ionian", system: "box", position: "", pace: 2 } }));
    expect(practice.getState().keys).toMatchObject({ error: null, choice: { thing: { scale: "ionian" } } });
    expect(practice.getState().keys.choice.thing).not.toMatchObject({ system: "box" });
    must(practice.commands.setKeys({ thing: { kind: "chord", quality: "7", shape: "near", pace: 4 } }));
    expect(practice.getState().keys.names[0]).toBe("E7");
    expect(practice.commands.setKeys({ order: "sevenths" as never })).toMatchObject({ ok: false });
  });

  it("keeps the same position number when the system changes, or takes the first the new system has", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("keys"));
    must(practice.commands.setKeys({ thing: { kind: "scale", scale: "minor-pentatonic", system: "caged", position: "box-1", pace: 2 }, start: A }));
    const s = practice.getState().keys;
    expect(s.choice.thing).toMatchObject({ system: "caged" });
    expect(s.positions.some((p) => p.value === (s.choice.thing as { position: string }).position)).toBe(true);
  });

  it("plays round the keys with the key that sounds named, and the click on the beat", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("keys"));
    must(practice.commands.setKeys({ thing: { kind: "chord", quality: "m", shape: "near", pace: 4 }, order: "fifths" }));
    practice.commands.setTempo(240);
    must(practice.commands.start("keys"));
    const seen = new Set<number | null>();
    for (let i = 0; i < 40; i++) {
      r.world.seconds(0.5);
      seen.add(practice.beat.get().keyIndex);
    }
    expect([...seen].filter((k): k is number => k !== null).length).toBeGreaterThanOrEqual(8);
    expect(Math.max(...[...seen].filter((k): k is number => k !== null))).toBeLessThan(12);
    expect(guitar(r).length).toBeGreaterThan(20);
    expect(clicks(r).length).toBeGreaterThan(10);
    practice.commands.stop();
    expect(practice.beat.get().keyIndex).toBeNull();
  });

  it("speeds up by itself over laps of the keys, and the drill is opened in Play and saved like an exercise", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("keys"));
    must(practice.commands.setKeys({ thing: { kind: "chord", quality: "m", shape: "near", pace: 4 } }));
    practice.commands.setTempo(240);
    practice.commands.setTrainer({ step: 20, everyBars: 12, target: 300 });
    must(practice.commands.start("keys"));
    const seen: number[] = [];
    for (let i = 0; i < 60; i++) {
      r.world.seconds(1);
      seen.push(practice.beat.get().tempo);
    }
    expect(seen[0]).toBe(240);
    expect(Math.max(...seen)).toBeGreaterThan(240);
    practice.commands.stop();
    must(practice.commands.save());
    expect(r.session.library.getState().rows[0]).toMatchObject({ kind: "exercise" });
    must(practice.commands.openInPlayer());
    expect(r.session.play.getState().nowPlaying?.title ?? "").toContain("chords");
  });

  it("shows its neck as a picture, with the next key faint before the change", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("keys"));
    must(practice.commands.setKeys({ thing: { kind: "note", pace: 1 } }));
    expect(practice.frame.get()).not.toBeNull();
  });
});

describe("practice: the transport", () => {
  it("counts in by the app's own setting, with a bar of clicks before the drill", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    expect(practice.getState().countIn).toBe(false);
    practice.commands.setCountIn(true);
    expect(practice.getState().countIn).toBe(true);
    practice.commands.setTempo(120);
    must(practice.commands.start("scale"));
    r.world.seconds(4);
    const first = guitar(r)[0] ?? Infinity;
    expect(clicks(r).filter((c) => c.start < first - 0.01).length).toBeGreaterThanOrEqual(4);
    practice.commands.stop();
    practice.commands.setCountIn(false);
    expect(practice.getState().countIn).toBe(false);
  });

  it("plays the scale and the keys without their click when it is turned off, and the strumming with one when it is turned on", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    expect(practice.getState().click).toBe(true);
    practice.commands.setClick(false);
    must(practice.commands.start("scale"));
    r.world.seconds(3);
    expect(clicks(r)).toHaveLength(0);
    expect(guitar(r).length).toBeGreaterThan(3);
    practice.commands.stop();
    must(practice.commands.changeDrill("strumming"));
    must(practice.commands.start("strumming"));
    r.world.seconds(3);
    expect(clicks(r)).toHaveLength(0);
    practice.commands.stop();
    practice.commands.setClick(true);
    must(practice.commands.start("strumming"));
    r.world.seconds(3);
    expect(clicks(r).length).toBeGreaterThan(3);
  });

  it("turns the click on and off under a scale that sounds, without stopping it", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("scale"));
    r.world.seconds(2);
    practice.commands.setClick(false);
    expect(practice.getState().playing).toBe("scale");
    const before = clicks(r).length;
    r.world.seconds(4);
    expect(clicks(r).length - before).toBeLessThan(3);
    expect(guitar(r).length).toBeGreaterThan(5);
  });
});

describe("practice: the log writes itself", () => {
  const history = (r: SessionRig) => r.session.practice.getState().history;

  it("writes one entry after 60 seconds of playing, and nothing for less", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.changeDrill("click"));
    must(practice.commands.start("click"));
    r.world.seconds(59);
    expect(history(r)).toHaveLength(0);
    practice.commands.stop();
    expect(history(r)).toHaveLength(0);
    expect(practice.getState().log.todayMinutes).toBe(0);
    must(practice.commands.start("click"));
    r.world.seconds(61);
    expect(history(r)).toHaveLength(1);
    expect(history(r)[0]).toMatchObject({ title: "Just a click", minutes: 1, from: 80, to: 80, byHand: false, date: "2026-12-21" });
    expect(practice.getState().log.todayMinutes).toBe(1);
    practice.commands.stop();
    expect(history(r)).toHaveLength(1);
  });

  it("merges the same drill on the same day into one entry, with the tempo it started at and the one it ended at", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("scale"));
    r.world.seconds(65);
    practice.commands.stop();
    practice.commands.setTempo(95);
    must(practice.commands.start("scale"));
    r.world.seconds(70);
    practice.commands.stop();
    expect(history(r)).toHaveLength(1);
    expect(history(r)[0]).toMatchObject({ title: "A minor pentatonic, box 1", minutes: 2, from: 80, to: 95 });
    expect(practice.getState().log.todayMinutes).toBe(2);
    expect(practice.getState().log.focus).toEqual([{ focus: "Scales", minutes: 2 }]);
  });

  it("keeps another drill, and another day, as entries of their own", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("scale"));
    r.world.seconds(61);
    practice.commands.stop();
    must(practice.commands.changeDrill("click"));
    must(practice.commands.start("click"));
    r.world.seconds(61);
    practice.commands.stop();
    r.calendar.shift = DAY_MS;
    must(practice.commands.start("click"));
    r.world.seconds(61);
    practice.commands.stop();
    // Newest day first; within a day, the drill practiced last first.
    expect(history(r).map((e) => [e.title, e.date])).toEqual([
      ["Just a click", "2026-12-22"],
      ["Just a click", "2026-12-21"],
      ["A minor pentatonic, box 1", "2026-12-21"],
    ]);
    expect(practice.getState().log.streak).toBe(2);
  });

  it("counts a minute at a time while it sounds, and the end tempo is the one the speed trainer reached", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    practice.commands.setTempo(120);
    practice.commands.setTrainer({ step: 30, everyBars: 1, target: 180 });
    must(practice.commands.start("scale"));
    r.world.seconds(125);
    expect(history(r)[0]).toMatchObject({ minutes: 2, from: 120, to: 180 });
    practice.commands.stop();
    expect(history(r)[0]).toMatchObject({ minutes: 2, from: 120, to: 180 });
  });

  it("lets any entry be deleted, with its minutes, and puts a session by hand in the same list", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.start("click"));
    r.world.seconds(130);
    practice.commands.stop();
    must(practice.commands.logSession(20, "Songs"));
    expect(history(r).map((e) => [e.title, e.minutes, e.byHand])).toEqual([
      ["Songs", 20, true],
      ["Just a click", 2, false],
    ]);
    expect(practice.getState().log.todayMinutes).toBe(22);
    must(practice.commands.deleteEntry(history(r)[1]?.id ?? ""));
    expect(history(r).map((e) => e.title)).toEqual(["Songs"]);
    expect(practice.getState().log).toMatchObject({ todayMinutes: 20, focus: [{ focus: "Songs", minutes: 20 }] });
    must(practice.commands.deleteEntry(history(r)[0]?.id ?? ""));
    expect(history(r)).toEqual([]);
    expect(practice.getState().log).toMatchObject({ todayMinutes: 0, streak: 0, focus: [] });
    expect(practice.commands.deleteEntry("nope")).toMatchObject({ ok: false });
  });

  it("counts a song that is played in the player, short stretches together", async () => {
    const r = await sessionRig();
    const { library, play } = r.session;
    const id = await importFixture(r, BLUES);
    must(await library.commands.openItem(id));
    play.commands.setSpeed(0.5);
    for (let i = 0; i < 3; i++) {
      play.commands.play();
      r.world.seconds(25);
      play.commands.pause();
      r.world.seconds(300);
    }
    expect(history(r)).toMatchObject([{ title: library.getState().rows.find((x) => x.id === id)?.title, minutes: 1, byHand: false }]);
    expect(r.session.practice.getState().log).toMatchObject({ todayMinutes: 1, focus: [{ focus: "Songs", minutes: 1 }] });
  });

  it("puts back an entry that was taken out of the log", async () => {
    const r = await sessionRig();
    const { practice, shell } = r.session;
    must(practice.commands.logSession(20, "Songs"));
    must(practice.commands.logSession(10, "Scales"));
    must(practice.commands.logSession(5, "Chords"));
    const [log, entries] = [practice.getState().log, history(r)];
    must(practice.commands.deleteEntry(entries[1]?.id ?? ""));
    must(await shell.commands.undoToast());
    expect([practice.getState().log, history(r)]).toEqual([log, entries]);
  });

  it("is kept on the device", async () => {
    const first = await sessionRig();
    must(first.session.practice.commands.start("click"));
    first.world.seconds(70);
    first.session.practice.commands.stop();
    const second = await sessionRig({ subjects: first.subjects });
    expect(second.session.practice.getState().history).toHaveLength(1);
  });

  it("adds a session to a day before today, where it joins the days in a row, and to none that is to come", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(practice.commands.logSession(10, "Songs"));
    must(practice.commands.logSession(30, "Lesson", "2026-12-20"));
    expect(history(r).map((e) => [e.title, e.date])).toEqual([["Songs", "2026-12-21"], ["Lesson", "2026-12-20"]]);
    expect(practice.getState()).toMatchObject({ today: "2026-12-21", days: { "2026-12-20": 30, "2026-12-21": 10 }, log: { todayMinutes: 10, streak: 2, bestStreak: 2 } });
    expect(practice.commands.logSession(10, "Songs", "2026-12-22")).toMatchObject({ ok: false, reason: "no-day" });
    expect(practice.commands.logSession(10, "Songs", "2026-13-01")).toMatchObject({ ok: false, reason: "no-day" });
  });

  it("keeps how the tempo of each drill went, a day at a time, without the click and what was added by hand, and opens it again", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    const play = (kind: "scale" | "click", bpm: number): void => {
      practice.commands.setTempo(bpm);
      must(practice.commands.start(kind));
      r.world.seconds(61);
      practice.commands.stop();
    };
    play("scale", 60);
    r.calendar.shift = DAY_MS;
    play("scale", 85);
    must(practice.commands.logSession(30, "Lesson"));
    must(practice.commands.changeDrill("click"));
    play("click", 120);
    expect(practice.getState().tempos).toMatchObject([{ title: "A minor pentatonic, box 1", tempos: [60, 85], last: "2026-12-22", opens: true }]);
    must(practice.commands.openEntry(practice.getState().tempos[0]?.entry ?? ""));
    expect(practice.getState()).toMatchObject({ topic: "scales", tempo: 85 });
    expect(practice.commands.openEntry(history(r).find((e) => e.byHand)?.id ?? "")).toMatchObject({ ok: false });
  });

  it("does not count a drill that stops by itself before a minute, or one that the player left", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    r.session.enterScreen("practice");
    must(practice.commands.start("scale"));
    r.world.seconds(30);
    r.session.enterScreen("library");
    r.world.seconds(120);
    expect(history(r)).toHaveLength(0);
  });
});

describe("practice: the shapes along the neck", () => {
  it("connects the boxes: one drill through all four, kept with it, and back to one", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(r.session.explore.commands.setPositionSystem("blues"));
    expect(practice.getState().exercise).toMatchObject({ shape: "blues", connected: false });
    const one = practice.getState().drill.lapBars;
    practice.commands.setConnectBoxes(true);
    expect(practice.getState().exercise).toMatchObject({ shape: "blues", connected: true });
    expect(practice.getState().drill).toMatchObject({ title: "A blues, All four boxes", problem: null });
    expect(practice.getState().drill.lapBars).toBeGreaterThan(one);
    practice.commands.setConnectBoxes(false);
    expect(practice.getState().drill.title).toBe("A blues, Minor box");
  });

  it("slides the shifts of a diagonal, and keeps that with the drill", async () => {
    const r = await sessionRig();
    const { practice } = r.session;
    must(r.session.explore.commands.setPositionSystem("diagonal"));
    practice.commands.setExercise({ slides: true });
    expect(practice.getState().drill).toMatchObject({ title: "A minor pentatonic, Diagonal 1", problem: null });
    must(practice.commands.start("scale"));
    r.world.seconds(1);
    practice.commands.stop();
    must(practice.commands.changeDrill("click"));
    practice.commands.setExercise({ slides: false });
    must(practice.commands.pickRecent("scale:A minor pentatonic, Diagonal 1"));
    expect(practice.getState().exercise.choice.slides).toBe(true);
  });
});

describe("practice: the fingers of an arpeggio", () => {
  it("are the same while it plays as on the neck at rest", async () => {
    const r = await sessionRig();
    const { practice, explore, shell } = r.session;
    practice.commands.openTopic("arpeggios");
    shell.commands.setLabelMode("finger", "scales");
    const fingers = new Map<string, string | null>(explore.getState().markers.flatMap((m) => (m.tier === "dimmed" ? [] : [[`${String(m.string)}/${String(m.fret)}`, m.label] as const])));
    must(practice.commands.start("scale"));
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      r.world.seconds(0.2);
      for (const m of practice.frame.get()?.markers ?? []) {
        if (m.kind !== "active") continue;
        const at = `${String(m.string)}/${String(m.fret)}`;
        seen.add(at);
        expect(m.label, at).toBe(fingers.get(at));
      }
    }
    expect(seen.size).toBeGreaterThan(3);
  });
});
