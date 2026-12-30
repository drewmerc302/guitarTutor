import { describe, expect, it } from "vitest";
import type { GuitarAudioEvent, MidiNote, NoteName } from "@gt/contracts";
import { decodeState, encodeState } from "@gt/persistence";
import { sessionRig, must } from "./rig";

const A: NoteName = { letter: "A", accidental: 0 };

const codeOf = (link: string): string => link.split("/").at(-1) ?? "";

describe("explore: the five lenses", () => {
  it("starts on a pattern worth playing, one position of it, with the neck around it", async () => {
    const { session } = await sessionRig();
    const s = session.explore.getState();
    expect(s.type).toBe("scale");
    expect(s.title).toBe("A minor pentatonic, box 1 (E shape)");
    expect(s.position).toMatchObject({ system: "box", index: 1, count: 5 });
    expect(s.position.current?.outline.length).toBeGreaterThan(0);
    expect(s.markers.length).toBeGreaterThan(8);
    expect(s.neck.frets.hiFret - s.neck.frets.loFret).toBeLessThan(12);
    expect(s.detail.notes).toEqual(["A", "C", "D", "E", "G"]);
  });

  it("offers only the position systems the scale can be cut into", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const systems = (): string[] => session.explore.getState().position.systems.map((x) => x.value);
    expect(systems()).toEqual(["caged", "box", "diagonal", "blues", "whole"]);
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    expect(systems()).toEqual(["caged", "3nps", "diagonal", "whole"]);
    expect(session.explore.getState().parentScale).toMatch(/major|Ionian/i);
    expect(commands.setPositionSystem("box")).toMatchObject({ ok: false });
    must(commands.setPositionSystem("3nps"));
    expect(session.explore.getState().position).toMatchObject({ system: "3nps", index: 1, count: 7 });
    must(commands.setPositionSystem("whole"));
    const s = session.explore.getState();
    expect(s.position).toMatchObject({ system: "whole", current: null, index: 0 });
    expect(s.neck.frets).toEqual({ loFret: 0, hiFret: 24 });
  });

  it("steps through the positions and round again", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.stepPosition(1);
    expect(session.explore.getState().position.index).toBe(2);
    commands.stepPosition(-1);
    commands.stepPosition(-1);
    expect(session.explore.getState().position.index).toBe(5);
  });

  it("a chord has every voicing with n of N, and the chosen one stands out on the neck", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "chord", root: A, quality: "m7" }));
    const s = session.explore.getState();
    expect(s.title).toContain("Am7");
    expect(s.voicings.length).toBeGreaterThan(3);
    expect(s.voicings.map((v) => v.index)).toEqual(s.voicings.map((_, i) => i + 1));
    expect(new Set(s.voicings.map((v) => v.count))).toEqual(new Set([s.voicings.length]));
    const bright = (): string[] =>
      session.explore.getState().markers.filter((m) => m.tier === "current").map((m) => `${String(m.string)}/${String(m.fret)}`);
    const first = bright();
    expect(first.length).toBeGreaterThan(2);
    expect(first.length).toBeLessThan(7);
    commands.stepVoicing(1);
    expect(session.explore.getState().voicingIndex).toBe(1);
    expect(bright()).not.toEqual(first);
    expect(s.detail.notes).toEqual(["A", "C", "E", "G"]);
  });

  it("an arpeggio is one shape with fingers, stepped like a position", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "arpeggio", root: A, quality: "m" }));
    const s = session.explore.getState();
    expect(s.position).toMatchObject({ index: 1, count: 5 });
    expect(s.markers.length).toBeGreaterThan(4);
    const form = s.position.current?.id;
    commands.stepPosition(1);
    expect(session.explore.getState().position.index).toBe(2);
    expect(session.explore.getState().position.current?.id).not.toBe(form);
    expect(session.explore.getState().markers).not.toEqual(s.markers);
    expect(commands.setLens({ type: "arpeggio", root: A, quality: "13" })).toMatchObject({ ok: false });
    expect(session.explore.getState().type).toBe("arpeggio");
  });

  it("triads show the three inversions and the octave on one string set, colored by inversion, by finger or by chord tone", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "triads", root: A, quality: "maj" }));
    const s = session.explore.getState();
    expect(s.triads).toMatchObject({ stringSet: [1, 2, 3], compareInversions: true });
    // The four sets of three neighboring strings, and all of them together.
    expect(s.triads?.stringSets.length).toBe(5);
    expect(s.markers.length).toBe(12);
    expect(new Set(s.markers.map((m) => m.colorKey)).size).toBe(3);
    commands.setCompareInversions(false);
    expect(session.explore.getState().markers.some((m) => m.colorKey.startsWith("finger:"))).toBe(true);
    session.shell.commands.setLabelMode("degree", "chords");
    expect(session.explore.getState().markers.every((m) => m.colorKey.startsWith("role:"))).toBe(true);
    must(commands.setStringSet([2, 3, 4]));
    expect(new Set(session.explore.getState().markers.map((m) => m.string))).toEqual(new Set([2, 3, 4]));
    expect(commands.setStringSet([1, 3, 5])).toMatchObject({ ok: false });
  });

  it("intervals are one at a time, and a view with several, or a set no scale holds, still shows", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "intervals", degrees: ["1", "b3", "5"] }));
    expect(session.explore.getState().intervals).toMatchObject({ picked: null, shapes: [], line: "" });
    expect(new Set(session.explore.getState().markers.map((m) => m.label))).toEqual(new Set(["1", "b3", "5"]));
    must(commands.setLens({ type: "intervals", degrees: ["1", "b2", "2", "b3", "3", "4"] }));
    expect(new Set(session.explore.getState().markers.map((m) => m.label)).size).toBe(6);
    must(commands.pickInterval("3"));
    expect(session.explore.getState()).toMatchObject({ title: "A up to C#: a major third", intervals: { picked: { number: "3", name: "Major third" } } });
    must(commands.pickInterval("1"));
    expect(session.explore.getState()).toMatchObject({ title: "A up to A: an octave", intervals: { picked: { number: "8", name: "Octave" } } });
    expect(new Set(session.explore.getState().markers.map((m) => m.label))).toEqual(new Set(["1"]));
  });
});

describe("explore: degrees and view", () => {
  it("opens a lens stored with an overlay without it", async () => {
    const { session } = await sessionRig();
    const key = { tonic: A, mode: "aeolian" } as const;
    const plain = { key, degreesRelativeTo: "key", labels: "degree", colorBy: "role", ghosts: false } as const;
    const lens = { ...plain, scale: "dorian", overlay: { ...plain, chord: { root: A, quality: "m7" }, degreesRelativeTo: "chord" } } as const;
    const code = encodeState({ screen: "explore", key, tuning: [64, 59, 55, 50, 45, 40] as MidiNote[], capo: 0, lens });
    if (!code.ok) throw new Error(code.message);
    expect(decodeState(code.value, { screen: "explore", key, tuning: [], capo: 0, lens: plain }).state.lens.overlay).toBeDefined();
    must(session.practice.commands.openLink(code.value));
    expect(session.explore.getState().choice).toEqual({ type: "scale", scale: "dorian" });
    expect(session.explore.getState().title).toContain("dorian");
    must(session.explore.commands.saveLens());
    expect(session.explore.getState().savedLenses[0]?.title).not.toContain("Am7");
  });

  it("hides and shows a degree", async () => {
    const { session } = await sessionRig();
    const n = session.explore.getState().markers.length;
    must(session.explore.commands.toggleDegree("b3"));
    expect(session.explore.getState().markers.length).toBeLessThan(n);
    must(session.explore.commands.toggleDegree("b3"));
    expect(session.explore.getState().markers.length).toBe(n);
    expect(session.explore.commands.toggleDegree("2")).toMatchObject({ ok: false });
  });

  it("says which degrees are hidden, and brings them all back", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const hidden = (): readonly string[] => session.explore.getState().hiddenDegrees;
    expect(hidden()).toEqual([]);
    must(commands.toggleDegree("b3"));
    must(commands.toggleDegree("5"));
    expect(hidden()).toEqual(["b3", "5"]);
    // The formula stays whole: the switches are made from it.
    expect(session.explore.getState().detail.degrees).toEqual(["1", "b3", "4", "5", "b7"]);
    must(commands.toggleDegree("b3"));
    expect(hidden()).toEqual(["5"]);
    commands.showAllDegrees();
    expect(hidden()).toEqual([]);
    must(commands.toggleDegree("b7"));
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    expect(hidden()).toEqual([]);
  });

  it("hides the degrees of a chord, too", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "chord", root: A, quality: "m7" }));
    const n = session.explore.getState().markers.length;
    must(commands.toggleDegree("b7"));
    expect(session.explore.getState().hiddenDegrees).toEqual(["b7"]);
    expect(session.explore.getState().markers.length).toBeLessThan(n);
  });

  it("follows its own key, and the tuning, capo and labels of the instrument", async () => {
    const { session } = await sessionRig();
    const { shell, explore } = session;
    explore.commands.setKey({ letter: "E", accidental: 0 }, "aeolian");
    expect(explore.getState().title).toMatch(/^E minor pentatonic/);
    shell.commands.setLabelMode("note", "scales");
    expect(explore.getState().markers.some((m) => m.label === "E")).toBe(true);
    must(shell.commands.setTuning("seven-string-standard"));
    expect(explore.getState().neck.strings).toBe(7);
    must(shell.commands.setCapo(3));
    expect(explore.getState().neck.nut?.kind ?? "capo").toBe("capo");
    shell.commands.setHandedness("left");
    expect(explore.getState().neck.handedness).toBe("left");
  });

  it("moves the frets in view, within the neck", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const width = (): number => session.explore.getState().neck.frets.hiFret - session.explore.getState().neck.frets.loFret;
    const w = width();
    commands.dragViewport(9);
    expect(session.explore.getState().neck.frets.loFret).toBe(9);
    expect(width()).toBe(w);
    commands.dragViewport(400);
    expect(session.explore.getState().neck.frets.hiFret).toBe(24);
    expect(() => commands.dragViewport(Number.NaN)).not.toThrow();
    commands.stepPosition(1);
    expect(session.explore.getState().neck.frets.loFret).toBeLessThan(9);
  });

  it("the state object stays the same until something changes", async () => {
    const { session } = await sessionRig();
    const s = session.explore.getState();
    session.practice.commands.setTempo(93);
    expect(session.explore.getState()).toBe(s);
  });
});

describe("explore: sound", () => {
  it("sounds one note, then the lens note by note or as a strum", async () => {
    const { session, sink } = await sessionRig();
    const { commands } = session.explore;
    commands.auditionNote(5, 0);
    expect(sink.handedOver().map((h) => (h.event as GuitarAudioEvent).midi)).toEqual([45]);
    sink.clear();
    commands.auditionLens();
    const run = sink.handedOver().map((h) => h.start);
    expect(run.length).toBeGreaterThan(8);
    expect(new Set(run).size).toBe(run.length);
    sink.clear();
    must(commands.setLens({ type: "chord", root: A, quality: "m" }));
    commands.auditionLens();
    const strum = sink.handedOver().map((h) => h.start);
    expect(strum.length).toBeGreaterThan(2);
    expect(Math.max(...strum) - Math.min(...strum)).toBeLessThan(0.3);
    expect(() => commands.auditionNote(99, 99)).not.toThrow();
  });
});

describe("explore: Hear it stops (spec 04 section 3.2)", () => {
  const stops = (sink: Awaited<ReturnType<typeof sessionRig>>["sink"]): number => sink.calls.filter((c) => c.kind === "stopAll").length;

  it("says it sounds while it sounds, and stops at once when asked; again, it starts from the beginning", async () => {
    const { session, sink } = await sessionRig();
    const { commands } = session.explore;
    expect(session.explore.getState().hearing).toBe(false);
    commands.auditionLens();
    expect(session.explore.getState().hearing).toBe(true);
    const first = sink.handedOver().map((h) => h.start - h.origin);
    const before = stops(sink);
    commands.stopLens();
    expect(session.explore.getState().hearing).toBe(false);
    expect(stops(sink)).toBe(before + 1);
    // Nothing of the run is left to sound.
    expect(sink.voices).toEqual([]);
    sink.clear();
    commands.auditionLens();
    expect(session.explore.getState().hearing).toBe(true);
    expect(sink.handedOver().map((h) => h.start - h.origin)).toEqual(first);
  });

  it("is over by itself when the last note has rung", async () => {
    const { session, world } = await sessionRig();
    session.explore.commands.auditionLens();
    expect(session.explore.getState().hearing).toBe(true);
    world.advance(30_000);
    expect(session.explore.getState().hearing).toBe(false);
  });

  it("a chord and triads too", async () => {
    const { session, world } = await sessionRig();
    const { commands } = session.explore;
    for (const lens of [{ type: "chord", root: A, quality: "m" }, { type: "triads", quality: "maj" }] as const) {
      must(commands.setLens(lens));
      commands.auditionLens();
      expect(session.explore.getState().hearing, lens.type).toBe(true);
      world.advance(30_000);
      expect(session.explore.getState().hearing, lens.type).toBe(false);
    }
  });

  it("stopping when nothing sounds does nothing", async () => {
    const { session, sink } = await sessionRig();
    const before = session.explore.getState();
    session.explore.commands.stopLens();
    expect(stops(sink)).toBe(0);
    expect(session.explore.getState()).toBe(before);
  });

  it("another sound stops it: a note of the neck cuts the run", async () => {
    const { session, sink } = await sessionRig();
    const { commands } = session.explore;
    commands.auditionLens();
    const before = stops(sink);
    commands.auditionNote(5, 0);
    expect(stops(sink)).toBe(before + 1);
    expect(session.explore.getState().hearing).toBe(false);
    expect(sink.voices.map((v) => (v.event as GuitarAudioEvent).midi)).toEqual([45]);
  });

  it("leaving the page stops it, and so does the start of its drill", async () => {
    const { session, sink } = await sessionRig();
    session.enterScreen("practice");
    session.explore.commands.auditionLens();
    const before = stops(sink);
    session.enterScreen("library");
    expect(stops(sink)).toBe(before + 1);
    expect(session.explore.getState().hearing).toBe(false);
    expect(sink.voices).toEqual([]);
    session.enterScreen("practice");
    session.explore.commands.auditionLens();
    must(session.practice.commands.start("scale"));
    expect(session.explore.getState().hearing).toBe(false);
  });
});

describe("explore: a frame of 12 frets (spec 04 section 3.2, DX-06)", () => {
  const frets = (session: Awaited<ReturnType<typeof sessionRig>>["session"]): { lo: number; hi: number } => {
    const f = session.explore.getState().neck.frets;
    return { lo: f.loFret, hi: f.hiFret };
  };

  it("room for 12 frets gives a window of 12 for the whole neck, intervals and triads, and the pages can be chosen", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.setRoom(12);
    must(commands.setPositionSystem("whole"));
    expect(frets(session)).toEqual({ lo: 0, hi: 12 });
    commands.dragViewport(12);
    expect(frets(session)).toEqual({ lo: 12, hi: 24 });
    must(commands.setLens({ type: "intervals", degrees: ["1", "3", "5"] }));
    commands.dragViewport(0);
    expect(frets(session)).toEqual({ lo: 0, hi: 12 });
    must(commands.setLens({ type: "triads", quality: "maj" }));
    const f = frets(session);
    expect(f.hi - f.lo).toBe(12);
  });

  it("room 0 and room for the whole neck keep the window as it was, so the drill in Practice is unchanged", async () => {
    for (const room of [0, 24, 60]) {
      const { session } = await sessionRig();
      const { commands } = session.explore;
      commands.setRoom(room);
      must(commands.setPositionSystem("whole"));
      expect(frets(session), `room ${room}`).toEqual({ lo: 0, hi: 24 });
      must(commands.setLens({ type: "intervals", degrees: ["1", "3", "5"] }));
      expect(frets(session), `room ${room}`).toEqual({ lo: 0, hi: 24 });
    }
  });
});

describe("explore: frets in view on a wide neck", () => {
  const frets = (session: Awaited<ReturnType<typeof sessionRig>>["session"]): { lo: number; hi: number; width: number } => {
    const f = session.explore.getState().neck.frets;
    return { lo: f.loFret, hi: f.hiFret, width: f.hiFret - f.loFret };
  };

  it("frames a position with a fret on each side while there is no room for more, as it always did", async () => {
    const { session } = await sessionRig();
    const first = frets(session);
    expect(first.width).toBeLessThan(8);
    for (const room of [0, 3, 6]) {
      session.explore.commands.setRoom(room);
      expect(frets(session), `room ${room}`).toEqual(first);
    }
  });

  it("shows as many frets as there is room for, with the position near the middle", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.stepPosition(1);
    commands.stepPosition(1);
    const place = session.explore.getState().position.current;
    if (place === null) throw new Error("no position");
    commands.setRoom(12);
    const f = frets(session);
    expect(f.width).toBe(12);
    expect(f.lo).toBeGreaterThan(0);
    expect(f.hi).toBeLessThanOrEqual(24);
    // The whole position is in view, and it is not at an edge.
    const used = session.explore.getState().markers.filter((m) => m.tier === "current").map((m) => m.fret);
    expect(Math.min(...used)).toBeGreaterThan(f.lo);
    expect(Math.max(...used)).toBeLessThan(f.hi);
    const mid = (Math.min(...used) + Math.max(...used)) / 2;
    expect(Math.abs(mid - (f.lo + f.hi) / 2)).toBeLessThanOrEqual(1.5);
  });

  it("keeps the nut in view when the position is near it", async () => {
    const { session } = await sessionRig();
    session.explore.commands.setRoom(12);
    expect(frets(session)).toEqual({ lo: 0, hi: 12, width: 12 });
  });

  it("shows the whole neck when it fits, and no more than there is", async () => {
    const { session } = await sessionRig();
    session.explore.commands.setRoom(24);
    expect(frets(session)).toEqual({ lo: 0, hi: 24, width: 24 });
    session.explore.commands.setRoom(60);
    expect(frets(session)).toEqual({ lo: 0, hi: 24, width: 24 });
  });

  it("does the same for a chord, an arpeggio and triads", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.setRoom(16);
    for (const lens of [{ type: "chord", quality: "m7" }, { type: "arpeggio", quality: "m7" }, { type: "triads", quality: "maj" }] as const) {
      must(commands.setLens(lens));
      const f = frets(session);
      expect(f.width, lens.type).toBeGreaterThanOrEqual(16);
      expect(f.hi, lens.type).toBeLessThanOrEqual(24);
      const used = session.explore.getState().markers.filter((m) => m.tier === "current").map((m) => m.fret);
      expect(Math.min(...used), lens.type).toBeGreaterThanOrEqual(f.lo);
      expect(Math.max(...used), lens.type).toBeLessThanOrEqual(f.hi);
    }
  });

  it("does not lose a view the player moved by hand when the window changes size", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.setRoom(8);
    commands.dragViewport(9);
    expect(frets(session)).toMatchObject({ lo: 9, width: 8 });
    commands.setRoom(12);
    expect(frets(session)).toMatchObject({ lo: 9, width: 12 });
    commands.setRoom(6);
    expect(frets(session)).toMatchObject({ lo: 9 });
    // A new position is framed afresh.
    commands.stepPosition(1);
    expect(frets(session).lo).not.toBe(9);
  });

  it("moves by hand within the wider view, and never past the neck", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.setRoom(14);
    commands.dragViewport(400);
    expect(frets(session)).toEqual({ lo: 10, hi: 24, width: 14 });
    commands.dragViewport(-5);
    expect(frets(session)).toMatchObject({ lo: 0, width: 14 });
  });

  it("tells the screen when the room changes, and only then", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const before = session.explore.getState();
    commands.setRoom(0);
    expect(session.explore.getState()).toBe(before);
    commands.setRoom(12);
    expect(session.explore.getState()).not.toBe(before);
    const now = session.explore.getState();
    commands.setRoom(12);
    expect(session.explore.getState()).toBe(now);
    expect(() => commands.setRoom(Number.NaN)).not.toThrow();
  });
});

describe("explore: the rest of the scale, faint round the position", () => {
  /** With room for 12 frets, as on a wide window: the faint notes are those of the frets in view. */
  const rig = async () => {
    const { session } = await sessionRig();
    session.explore.commands.setRoom(12);
    return session;
  };
  type S = Awaited<ReturnType<typeof rig>>;
  const cells = (session: S, tier: "current" | "dimmed"): string[] =>
    session.explore.getState().markers.filter((m) => m.kind === "context" && m.tier === tier).map((m) => `${String(m.string)}/${String(m.fret)}`);
  const state = (session: S) => session.explore.getState();

  it("draws every other note of the scale faintly, and the position as it was", async () => {
    const session = await rig();
    const current = cells(session, "current");
    const faint = cells(session, "dimmed");
    expect(current).toHaveLength(12);
    expect(faint.length).toBeGreaterThan(20);
    expect(faint.filter((c) => current.includes(c))).toEqual([]);
    expect(new Set([...current, ...faint]).size).toBe(current.length + faint.length);
    // The whole scale is there: with the whole neck chosen the same cells are all current.
    must(session.explore.commands.setPositionSystem("whole"));
    expect(cells(session, "dimmed")).toEqual([]);
    const whole = cells(session, "current");
    for (const c of [...current, ...faint]) expect(whole).toContain(c);
  });

  it("does it for boxes, three notes a string and CAGED alike, and for every position of them", async () => {
    const session = await rig();
    const { commands } = session.explore;
    for (const [scale, system] of [["minor-pentatonic", "box"], ["minor-pentatonic", "caged"], ["ionian", "3nps"], ["ionian", "caged"]] as const) {
      must(commands.setLens({ type: "scale", scale }));
      must(commands.setPositionSystem(system));
      for (let i = 0; i < state(session).position.count; i++) {
        expect(cells(session, "dimmed").length, `${scale} ${system} ${i}`).toBeGreaterThan(10);
        commands.stepPosition(1);
      }
    }
  });

  it("keeps the roots outside the position roots, faint, and says where they are outside of", async () => {
    const session = await rig();
    const faint = state(session).markers.filter((m) => m.tier === "dimmed");
    expect(faint.some((m) => m.role === "root")).toBe(true);
    for (const m of faint) expect(m.a11yLabel).toMatch(/, outside Box 1$/);
    for (const m of state(session).markers.filter((x) => x.tier === "current")) expect(m.a11yLabel).not.toMatch(/outside/);
  });

  it("hides a degree the player hides in both tiers", async () => {
    const session = await rig();
    const { commands } = session.explore;
    const all = state(session).markers.length;
    must(commands.toggleDegree("b3"));
    const after = state(session).markers;
    expect(after.length).toBeLessThan(all);
    expect(after.filter((m) => m.label === "b3")).toEqual([]);
    expect(after.filter((m) => m.tier === "dimmed").length).toBeGreaterThan(10);
  });

  it("does the same for an arpeggio: its other notes are faint, its shape is as it was", async () => {
    const session = await rig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "arpeggio", root: A, quality: "m7" }));
    const current = cells(session, "current");
    const faint = cells(session, "dimmed");
    expect(current.length).toBeGreaterThan(4);
    expect(faint.length).toBeGreaterThan(10);
    expect(faint.filter((c) => current.includes(c))).toEqual([]);
    for (const m of state(session).markers.filter((x) => x.tier === "dimmed")) expect(m.a11yLabel).toMatch(/, outside A shape$/);
    must(commands.toggleDegree("b3"));
    expect(state(session).markers.filter((m) => m.label === "b3")).toEqual([]);
  });

  it("leaves chords and triads as they were", async () => {
    const session = await rig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "chord", root: A, quality: "m7" }));
    for (const m of state(session).markers.filter((x) => x.tier === "dimmed")) expect(m.a11yLabel).not.toMatch(/outside/);
    must(commands.setLens({ type: "triads", root: A, quality: "maj" }));
    expect(cells(session, "dimmed")).toEqual([]);
  });

  it("sounds the position only when the lens is heard, and not the faint notes", async () => {
    const { session, sink } = await sessionRig();
    session.explore.commands.auditionLens();
    const run = sink.handedOver();
    expect(run.length).toBeGreaterThan(8);
    expect(run.length).toBeLessThanOrEqual(12);
  });
});

describe("explore: chord designer", () => {
  it("names what the tapped notes make", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    commands.setDesigner(true);
    for (const [s, f] of [[5, 0], [4, 2], [3, 2], [2, 1], [1, 0]] as const) commands.auditionNote(s, f);
    let d = session.explore.getState().designer;
    expect(d.name).toBe("Am");
    expect(d.diagram?.name).toBe("Am");
    expect(d.notes.length).toBe(5);
    commands.auditionNote(3, 0);
    d = session.explore.getState().designer;
    expect(d.notes.length).toBe(5);
    expect(d.name).toBe("Am7");
    commands.auditionNote(3, 0);
    expect(session.explore.getState().designer.notes.length).toBe(4);
    commands.clearDesigner();
    expect(session.explore.getState().designer).toMatchObject({ active: true, notes: [], name: null });
  });

  it("is turned off when chords are left by any way, and keeps its notes; another chord leaves it on", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const designer = () => session.explore.getState().designer;
    must(commands.saveLens("Pentatonic"));
    const saved = session.explore.getState().savedLenses[0]?.id ?? "";
    const link = await session.practice.commands.copyLink();
    must(link);
    must(commands.setLens({ type: "chord", quality: "maj" }));
    commands.setDesigner(true);
    commands.auditionNote(5, 3);
    const placed = designer().notes;
    commands.setRoot(A);
    must(commands.setType("m7"));
    expect(designer().active).toBe(true);

    const ways: (() => unknown)[] = [
      () => must(commands.setLens({ type: "scale", scale: "minor-pentatonic" })),
      () => must(commands.setLens({ type: "triads", quality: "maj" })),
      () => must(commands.setLens({ type: "arpeggio", quality: "m" })),
      () => must(commands.setLens({ type: "intervals", degrees: ["1", "5"] })),
      () => must(commands.openSavedLens(saved)),
      () => must(session.practice.commands.openLink(codeOf(link.link ?? ""))),
    ];
    for (const leave of ways) {
      must(commands.setLens({ type: "chord", quality: "maj" }));
      commands.setDesigner(true);
      leave();
      expect(designer().active).toBe(false);
      commands.auditionNote(2, 5);
      expect(designer().notes).toEqual(placed);
    }
    must(commands.setLens({ type: "chord", quality: "maj" }));
    commands.setDesigner(true);
    expect(designer().notes).toEqual(placed);
  });
});

describe("explore: keeping and sharing", () => {
  it("saves a lens and shows it again", async () => {
    const { session, storage } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    must(commands.setPositionSystem("3nps"));
    commands.stepPosition(1);
    const title = session.explore.getState().title;
    must(commands.saveLens("My shape"));
    // The same view again, with no name of its own, is not kept twice.
    must(commands.saveLens());
    expect(session.explore.getState().savedLenses).toHaveLength(1);
    expect(session.shell.getState().toast?.text).toBe("Already saved: My shape");
    // It opens in the tuning it was saved in.
    must(session.shell.commands.setTuning("drop-d"));
    must(commands.openSavedLens(session.explore.getState().savedLenses[0]?.id ?? ""));
    expect(session.shell.getState().instrument.tuningId).toBe("standard");
    must(commands.setLens({ type: "chord", root: A, quality: "m" }));
    const saved = session.explore.getState().savedLenses[0];
    expect(saved).toMatchObject({ name: "My shape", title });
    must(commands.openSavedLens(saved?.id ?? ""));
    expect(session.explore.getState().title).toBe(title);
    expect(session.library.getState().rows).toMatchObject([{ kind: "lens", title: "My shape" }]);
    await session.flush();
    expect((await sessionRig({ storage })).session.explore.getState().savedLenses.length).toBe(1);
  });

  it("a saved view or a link comes back with the root lowest, whatever was chosen since", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const state = () => session.explore.getState();
    must(commands.setLens({ type: "chord", root: A, quality: "maj" }));
    const shape = state().voicings[0]?.name;
    must(commands.saveLens("Open A"));
    const link = await session.practice.commands.copyLink();
    must(link);
    for (const open of [() => commands.openSavedLens(state().savedLenses[0]?.id ?? ""), () => session.practice.commands.openLink(codeOf(link.link ?? ""))]) {
      must(commands.setLowestNote("3"));
      expect(state().voicings[0]?.name).toBe("A/C#");
      must(open());
      expect(state().lowestNote?.value).toBe("1");
      expect(state().voicings[0]?.name).toBe(shape);
    }
  });

  it("a link brings back every kind of lens, its key, tuning and capo", async () => {
    const make = await sessionRig();
    const { commands } = make.session.explore;
    const { shell } = make.session;
    make.session.explore.commands.setKey({ letter: "F", accidental: 1 }, "dorian");
    must(shell.commands.setTuning("drop-d"));
    must(shell.commands.setCapo(2));
    const cases: (() => void)[] = [
      () => must(commands.setLens({ type: "scale", scale: "minor-pentatonic" })),
      () => must(commands.setLens({ type: "chord", root: A, quality: "maj7" })),
      () => must(commands.setLens({ type: "arpeggio", root: A, quality: "m7" })),
      () => must(commands.setLens({ type: "triads", root: A, quality: "m" })),
      () => must(commands.setLens({ type: "intervals", degrees: ["1", "b3", "5"] })),
      () => must(commands.setLens({ type: "scale", scale: "aeolian" })),
    ];
    for (const set of cases) {
      set();
      commands.stepPosition(1);
      const r = await make.session.practice.commands.copyLink();
      must(r);
      expect(make.copied.at(-1)).toBe(r.link);
      const open = await sessionRig();
      must(open.session.practice.commands.openLink(codeOf(r.link ?? "")));
      const [a, b] = [make.session.explore.getState(), open.session.explore.getState()];
      expect(b.type).toBe(a.type);
      expect(b.title).toBe(a.title);
      expect(b.position.index).toBe(a.position.index);
      expect(b.markers).toEqual(a.markers);
      expect(open.session.explore.getState().key).toEqual(make.session.explore.getState().key);
    }
  });

  it("a damaged link changes nothing it cannot read and says so", async () => {
    const { session } = await sessionRig();
    const title = session.explore.getState().title;
    for (const bad of ["", "v9.zzz", "v1.%%%", "x".repeat(5000)]) {
      expect(session.practice.commands.openLink(bad)).toMatchObject({ ok: false });
      expect(session.explore.getState().title).toBe(title);
      expect(session.practice.getState().message).toMatch(/link/);
    }
  });

  it("gives the link when the clipboard is not allowed", async () => {
    const { session } = await sessionRig({ copyText: () => Promise.reject(new Error("denied")) });
    const r = await session.practice.commands.copyLink();
    expect(r).toMatchObject({ ok: false });
    expect(r.link).toMatch(/#\/practice\//);
  });

  it("is a drill at once: whatever is on the neck is what Start plays", async () => {
    const { session } = await sessionRig();
    expect(session.practice.getState().exercise).toMatchObject({ lensTitle: "A minor pentatonic, box 1 (E shape)", error: null });
    expect(session.practice.getState().exercise.summary?.noteCount).toBeGreaterThan(8);
    must(session.explore.commands.setLens({ type: "scale", scale: "dorian" }));
    expect(session.practice.getState().drill).toMatchObject({ kind: "scale", title: "A dorian, A shape", problem: null });
  });
});

describe("explore: the roots of the chord pickers", () => {
  const labels = (s: { roots: readonly { label: string }[] }): string[] => s.roots.map((r) => r.label);

  it("go round the circle of fifths from the key note, the notes of the key spelled as the key spells them and the others the usual way", async () => {
    const { session } = await sessionRig();
    expect(labels(session.explore.getState())).toEqual(["A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F", "C", "G", "D"]);
    session.explore.commands.setKey({ letter: "E", accidental: 0 }, "ionian");
    expect(labels(session.explore.getState())).toEqual(["E", "B", "F#", "C#", "G#", "D#", "Bb", "F", "C", "G", "D", "A"]);
    session.explore.commands.setKey({ letter: "F", accidental: 0 }, "ionian");
    expect(labels(session.explore.getState())).toEqual(["F", "C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb"]);
  });

  it("are twelve different notes whichever the key", async () => {
    const { session } = await sessionRig();
    for (const [tonic, mode] of [[{ letter: "B", accidental: -1 }, "dorian"], [{ letter: "F", accidental: 1 }, "ionian"], [{ letter: "C", accidental: 0 }, "locrian"]] as const) {
      session.explore.commands.setKey(tonic, mode);
      const { roots } = session.explore.getState();
      expect(roots).toHaveLength(12);
      expect(new Set(roots.map((r) => r.label)).size).toBe(12);
      expect(roots[0]?.note).toEqual(tonic);
    }
  });
});
