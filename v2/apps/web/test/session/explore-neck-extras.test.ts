import { describe, expect, it } from "vitest";
import type { GuitarAudioEvent, Instrument, NoteName } from "@gt/contracts";
import { voicings } from "@gt/fretboard";
import { keyItems } from "../../src/screens/explore/words";
import { sessionRig, must } from "./rig";

const A: NoteName = { letter: "A", accidental: 0 };
const STANDARD: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };
const FINGER_KEY = "0 open, 1 index, 2 middle, 3 ring, 4 little";

async function rig() {
  const { session, sink } = await sessionRig();
  // The whole neck has room, so that nothing is left out of the frets in view.
  session.explore.commands.setRoom(24);
  const state = () => session.explore.getState();
  return { session, sink, state, commands: session.explore.commands };
}
type Rig = Awaited<ReturnType<typeof rig>>;

const cell = (m: { string: number; fret: number }): string => `${String(m.string)}/${String(m.fret)}`;
const current = (r: Rig) => r.state().markers.filter((m) => m.tier === "current");

describe("finger numbers on chords", () => {
  /** Steps to the first shape that passes, and gives the voicing the engine has at that place. */
  async function shapeOf(wanted: (frets: readonly (number | null)[], barres: number) => boolean) {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: A, quality: "maj" }));
    r.session.shell.commands.setLabelMode("finger");
    const list = voicings(STANDARD, { root: A, quality: "maj" });
    if (!list.ok) throw new Error("no voicings");
    const at = list.value.findIndex((v) => wanted(v.frets, v.barres.length));
    expect(at).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < at; i++) r.commands.stepVoicing(1);
    return { r, voicing: list.value[at] as NonNullable<(typeof list.value)[number]> };
  }

  const expectFingers = (r: Rig, voicing: { frets: readonly (number | null)[]; fingers: readonly (number | null)[] }): void => {
    const want = new Map(voicing.frets.flatMap((fret, i) => (fret === null ? [] : [[cell({ string: i + 1, fret }), String(voicing.fingers[i])] as const])));
    expect(new Map(current(r).map((m) => [cell(m), m.label]))).toEqual(want);
    for (const m of r.state().markers.filter((x) => x.tier === "dimmed")) expect(m.label).toBeNull();
  };

  it("numbers an open A as the voicing does, with no bar", async () => {
    const { r, voicing } = await shapeOf((frets, barres) => frets[4] === 0 && frets[0] === 0 && barres === 0);
    expectFingers(r, voicing);
    expect(r.state().bars).toEqual([]);
    expect(r.state().fingerKey).toBe(true);
    expect(keyItems(r.state()).map((i) => i.label)).toContain(FINGER_KEY);
  });

  it("numbers the E-shape barre at fret 5 and gives its bar, only with Fingers and no designer", async () => {
    const { r, voicing } = await shapeOf((frets) => frets.join() === "5,5,6,7,7,5");
    expectFingers(r, voicing);
    const [bar] = r.state().bars;
    expect(r.state().bars).toHaveLength(1);
    const at = (string: number) => r.state().markers.find((m) => m.string === string && m.fret === 5)?.rest;
    expect(bar).toEqual({ from: at(1), to: at(6) });
    r.commands.setDesigner(true);
    expect(r.state().bars).toEqual([]);
    r.commands.setDesigner(false);
    r.session.shell.commands.setLabelMode("degree");
    expect(r.state().bars).toEqual([]);
    expect(r.state().fingerKey).toBe(false);
    expect(keyItems(r.state()).map((i) => i.label)).not.toContain(FINGER_KEY);
  });
});

describe("triads on all strings", () => {
  async function all() {
    const r = await rig();
    must(r.commands.setLens({ type: "triads", root: A, quality: "maj" }));
    return r;
  }

  it("shows the chosen inversion on every set, with every repeat up the neck, colored by role", async () => {
    const r = await all();
    const sets = r.state().triads?.stringSets ?? [];
    expect(sets[0]).toEqual({ value: "all", label: "All strings" });
    expect(r.state().triads?.stringSet).toEqual([1, 2, 3]);
    must(r.commands.setStringSet("all"));
    expect(r.state().title).toBe("A triads, root position, all strings");
    expect(r.state().markers.every((m) => m.colorKey.startsWith("role:"))).toBe(true);
    const have = new Set(current(r).map(cell));
    // The two high repeats: strings 2 to 4 at frets 17 to 19, and strings 3 to 5 at frets 21 to 24.
    for (const c of ["2/17", "3/18", "4/19", "3/21", "4/23", "5/24"]) expect(have.has(c), c).toBe(true);
    // No fewer than each set alone shows of the same inversion (its root is the lowest note).
    for (const set of sets.slice(1)) {
      must(r.commands.setStringSet(set.value));
      r.commands.setCompareInversions(true);
      for (const m of current(r).filter((x) => x.colorKey === "inversion:0")) expect(have.has(cell(m)), `${String(set.label)} ${cell(m)}`).toBe(true);
    }
  });

  it("names the other inversions, keeps the compare switch for one set, and plays low to high", async () => {
    const r = await all();
    r.commands.setCompareInversions(false);
    must(r.commands.setStringSet("all"));
    must(r.commands.setInversion(1));
    expect(r.state().title).toBe("A triads, first inversion, all strings");
    must(r.commands.setInversion(2));
    expect(r.state().title).toBe("A triads, second inversion, all strings");
    r.commands.auditionLens();
    // The notes of a strum start within a moment of each other; the triads are 0.7 s apart.
    const heard = r.sink.handedOver().map((h) => ({ step: Math.round((h.start - h.origin) / 0.7), midi: (h.event as GuitarAudioEvent).midi }));
    // The lowest note of each strum does not go down from one triad to the next.
    const lowest = [...new Set(heard.map((h) => h.step))].sort((a, b) => a - b).map((step) => Math.min(...heard.filter((h) => h.step === step).map((h) => h.midi)));
    expect(lowest.length).toBeGreaterThan(4);
    expect(lowest).toEqual([...lowest].sort((a, b) => a - b));
    must(r.commands.setStringSet([1, 2, 3]));
    expect(r.state().triads).toMatchObject({ compareInversions: false, inversion: 2 });
  });
});

describe("pick order of an arpeggio", () => {
  async function eShape() {
    const r = await rig();
    must(r.commands.setLens({ type: "arpeggio", root: A, quality: "maj" }));
    for (let i = 0; i < 5 && r.state().position.current?.id !== "E"; i++) r.commands.stepPosition(1);
    expect(r.state().position.current?.id).toBe("E");
    return r;
  }
  const numbered = (r: Rig) => current(r).filter((m) => m.label !== null).sort((a, b) => Number(a.label) - Number(b.label));

  it("is off to start with, then numbers seven notes from string 6 to string 1", async () => {
    const r = await eShape();
    expect(r.state().pickOrder).toBe(false);
    expect(r.state().pickPath).toEqual([]);
    const before = r.state().markers.map((m) => m.label);
    r.commands.setPickOrder(true);
    const notes = numbered(r);
    expect(notes.map((m) => m.label)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
    expect(notes.map((m) => m.string)).toEqual([6, 5, 5, 4, 3, 2, 1]);
    expect(notes[1]?.fret).toBeLessThan(notes[2]?.fret ?? 0);
    notes.forEach((m, i) => expect(m.a11yLabel.endsWith(`, pick ${String(i + 1)}`), m.a11yLabel).toBe(true));
    for (const m of r.state().markers.filter((x) => x.tier === "dimmed")) expect(m.label).toBeNull();
    expect(r.state().pickPath.map((s) => s.from)).toEqual(notes.slice(0, -1).map((m) => m.rest));
    expect(r.state().pickPath.map((s) => s.last)).toEqual([false, false, false, false, false, true]);
    expect(keyItems(r.state()).map((i) => i.label)).toContain("Pick order, low to high");
    r.commands.setPickOrder(false);
    expect(r.state().markers.map((m) => m.label)).toEqual(before);
    expect(r.state().pickPath).toEqual([]);
  });

  it("does not number a hidden degree, nor an overlay's own notes", async () => {
    const r = await eShape();
    r.commands.setPickOrder(true);
    must(r.commands.toggleDegree("3"));
    must(r.commands.setOverlay({ type: "scale", scale: "minor-pentatonic" }));
    const notes = numbered(r);
    expect(notes.map((m) => m.label)).toEqual(notes.map((_, i) => String(i + 1)));
    expect(notes.length).toBeLessThan(7);
    for (const m of notes) expect(r.state().membership[m.key]).not.toBe("b");
    for (const m of r.state().markers.filter((x) => r.state().membership[x.key] === "b")) expect(m.label).toBeNull();
  });
});

describe("marker names say what is on the neck", () => {
  const names = (r: Rig): string[] => current(r).map((m) => m.a11yLabel);
  const has = (r: Rig, text: string): void => expect(names(r).some((n) => n.includes(`, ${text}`)), `${text}: ${names(r).join("; ")}`).toBe(true);

  it("names a chord, an arpeggio and triads for the chord", async () => {
    const r = await rig();
    for (const type of ["chord", "arpeggio", "triads"] as const) {
      must(r.commands.setLens({ type, root: A, quality: "maj" }));
      has(r, "fifth of A major chord");
      has(r, "third of A major chord");
      for (const m of r.state().markers) expect(m.a11yLabel).toContain(" of A major chord");
    }
  });

  it("names the type of the chord shown, in the chart's spoken words, and not its family", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: { letter: "B", accidental: 0 }, quality: "m7b5" }));
    has(r, "root of B minor 7 flat 5 chord");
    must(r.commands.setLens({ type: "arpeggio", root: A, quality: "maj7" }));
    has(r, "root of A major 7 chord");
    must(r.commands.setLens({ type: "triads", root: A, quality: "sus4" }));
    has(r, "root of A sus 4 chord");
    // A type with no spoken words of its own is said as it is written, as on the chart.
    must(r.commands.setLens({ type: "chord", root: { letter: "C", accidental: 1 }, quality: "7" }));
    has(r, "root of C sharp 7 chord");
    must(r.commands.setLens({ type: "chord", root: A, quality: "7" }));
    has(r, "root of A7 chord");
    must(r.commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
    must(r.commands.setPositionSystem("whole"));
    must(r.commands.setOverlay({ type: "chord", root: { letter: "F", accidental: 0 }, quality: "maj7" }));
    expect(r.state().markers.some((m) => m.a11yLabel.includes(", root of F major 7 chord"))).toBe(true);
  });

  it("names a scale for the scale shown, not the key's mode, and intervals for their note", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "scale", scale: "ionian" }));
    has(r, "third of A major");
    must(r.commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
    has(r, "flat third of A minor pentatonic");
    must(r.commands.setLens({ type: "intervals", degrees: ["1", "3"] }));
    has(r, "third of A");
    for (const n of names(r)) expect(n).toMatch(/ of A(, |$)/);
  });

  it("names a note of an overlay for its own lens, a note of both for the first, and draws the same", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
    must(r.commands.setOverlay({ type: "chord", root: { letter: "C", accidental: 0 }, quality: "maj" }));
    for (const m of r.state().markers.filter((x) => x.tier === "current")) {
      const side = r.state().membership[m.key];
      expect(m.a11yLabel, side).toContain(side === "b" ? " of C major chord" : " of A minor pentatonic");
    }
    // An overlay is limited to the position, so the whole neck is needed for notes of its own: F is not in the first scale.
    must(r.commands.setPositionSystem("whole"));
    must(r.commands.setOverlay({ type: "chord", root: { letter: "F", accidental: 0 }, quality: "maj" }));
    const f = r.state().markers.find((m) => r.state().membership[m.key] === "b" && m.a11yLabel.startsWith("F,"));
    expect(f?.a11yLabel).toContain(", root of F major chord");
    expect(f?.label).toBe("b6");
  });
});

describe("diagonals and blues boxes", () => {
  it("draws a pentatonic diagonal as three blocks, the rest of the scale faint, with no next one to show", async () => {
    const r = await rig();
    must(r.commands.setPositionSystem("diagonal"));
    const s = r.state();
    expect(s.title).toBe("A minor pentatonic, Diagonal 1");
    expect(s.position).toMatchObject({ index: 1, count: 2 });
    expect(s.position.current?.outline).toHaveLength(3);
    expect(s.nextPosition).toBeNull();
    expect(keyItems(s).map((i) => i.id)).toContain("faint");
    expect(s.boxMap).toEqual([]);
  });

  it("has the four blues boxes on one map, the one on view with its own notes and its color notes", async () => {
    const r = await rig();
    must(r.commands.setPositionSystem("blues"));
    r.commands.stepPosition(1);
    r.commands.stepPosition(1);
    const s = r.state();
    expect(s.title).toBe("A blues, B.B. King box");
    expect(s.position).toMatchObject({ index: 3, count: 4 });
    expect(s.boxMap.map((b) => [b.number, b.label, b.current])).toEqual([[1, "Minor box", false], [2, "Albert King box", false], [3, "B.B. King box", true], [4, "Major box", false]]);
    expect(current(r).map(cell).sort()).toEqual(["1/10", "1/12", "2/10", "2/12", "3/11", "3/9"]);
    const colors = s.markers.filter((m) => s.colorNotes.includes(m.key));
    expect(colors.map((m) => [cell(m), m.label])).toEqual([["3/12", "b7"], ["2/13", "b3"]]);
    for (const m of colors) expect(m.a11yLabel).toContain("color note");
    // Two scales meet in it: the formula is the box's own, and so is the key.
    expect(s.detail.degrees).toEqual(["1", "2", "4", "5", "6"]);
    expect(keyItems(s).map((i) => i.label)).toEqual(["Root", "Scale tone", "Color note"]);
    must(r.commands.toggleDegree("6"));
    expect(current(r).map(cell)).not.toContain("3/11");
  });

  it("offers them for the scales that have them, and starts no lens in them", async () => {
    const r = await rig();
    const offered = () => r.state().position.systems.map((x) => x.value);
    expect(offered()).toEqual(["caged", "box", "diagonal", "blues", "whole"]);
    must(r.commands.setPositionSystem("blues"));
    must(r.commands.setLens({ type: "scale", scale: "ionian" }));
    expect(offered()).toEqual(["caged", "3nps", "diagonal", "whole"]);
    expect(r.state().position.system).toBe("caged");
  });
});
