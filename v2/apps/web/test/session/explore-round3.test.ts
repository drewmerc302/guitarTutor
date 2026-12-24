import { describe, expect, it } from "vitest";
import type { ChordQualityId, Instrument, NoteName, Position, Voicing } from "@gt/contracts";
import { noteAt, positions, voicings } from "@gt/fretboard";
import { CHORDS, pc } from "@gt/theory";
import { keyItems } from "../../src/screens/explore/words";
import { standingWords } from "../../src/screens/explore/say";
import { nextPosition, shapeForRoot } from "../../src/session/explore";
import { sessionRig, must } from "./rig";
import type { TriadStrings } from "../../src/session/types";

const A: NoteName = { letter: "A", accidental: 0 };
const STANDARD: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

async function rig() {
  const { session, sink } = await sessionRig();
  // The whole neck has room, so that nothing is left out of the frets in view.
  session.explore.commands.setRoom(24);
  const state = () => session.explore.getState();
  return { session, sink, state, commands: session.explore.commands };
}
type Rig = Awaited<ReturnType<typeof rig>>;

const cell = (m: { string: number; fret: number }): string => `${String(m.string)}/${String(m.fret)}`;

const boxes = (): readonly Position[] => {
  const r = positions(STANDARD, A, "minor-pentatonic", "box");
  if (!r.ok) throw new Error("no boxes");
  return r.value;
};

describe("the next position", () => {
  it("is box 2 after box 1 of A minor pentatonic", () => {
    const all = boxes();
    expect(nextPosition(all, 0, 24)).toEqual(all[1]);
  });

  it("starts higher than the one on the neck from every box, moved by whole octaves and no more", () => {
    const all = boxes();
    all.forEach((now, i) => {
      const next = nextPosition(all, i, 24) as Position;
      const plain = all[(i + 1) % all.length] as Position;
      expect(next.id).toBe(plain.id);
      expect((next.loFret - plain.loFret) % 12).toBe(0);
      expect(next.loFret).toBeGreaterThan(now.loFret);
      expect(next.loFret - 12).toBeLessThanOrEqual(now.loFret);
    });
  });

  it("is the first one an octave up after the highest, or nothing where that does not fit", () => {
    // G shape is the highest of A minor's CAGED shapes or not: take the list in order up the neck.
    const all = [...boxes()].sort((a, b) => a.loFret - b.loFret);
    const last = all.length - 1;
    const first = all[0] as Position;
    const up = nextPosition(all, last, 24) as Position;
    expect(up.id).toBe(first.id);
    expect(up.loFret).toBe(first.loFret + 12);
    expect(up.notes.map((n) => n.fret)).toEqual(first.notes.map((n) => n.fret + 12));
    expect(nextPosition(all, last, up.hiFret - 1)).toBeNull();
  });

  it("is offered for a scale cut into positions, with no overlay, and starts off", async () => {
    const r = await rig();
    expect(r.state().nextPosition).toMatchObject({ on: false, word: "box", none: false, outline: [], keys: [] });
    must(r.commands.setPositionSystem("caged"));
    expect(r.state().nextPosition?.word).toBe("shape");
    must(r.commands.setPositionSystem("whole"));
    expect(r.state().nextPosition).toBeNull();
    must(r.commands.setLens({ type: "scale", scale: "ionian" }));
    must(r.commands.setPositionSystem("3nps"));
    expect(r.state().nextPosition?.word).toBe("position");
    must(r.commands.setOverlay({ type: "chord", quality: "maj" }));
    expect(r.state().nextPosition).toBeNull();
    must(r.commands.setLens({ type: "chord", quality: "maj" }));
    expect(r.state().nextPosition).toBeNull();
  });

  it("marks its own notes, names them, keys them and leaves the shared ones solid; stepping moves both", async () => {
    const r = await rig();
    const solid = new Set(r.state().markers.filter((m) => m.tier === "current").map(cell));
    r.commands.setShowNext(true);
    const next = r.state().nextPosition;
    const marked = r.state().markers.filter((m) => next?.keys.includes(m.key));
    expect(next?.outline.length).toBeGreaterThan(0);
    const box2 = boxes()[1] as Position;
    expect(new Set(marked.map(cell))).toEqual(new Set(box2.notes.map(cell).filter((c) => !solid.has(c))));
    for (const m of marked) expect(m.a11yLabel).toMatch(/, in the next box$/);
    expect(new Set(r.state().markers.filter((m) => m.tier === "current").map(cell))).toEqual(solid);
    expect(keyItems(r.state()).find((i) => i.id === "nextPosition")).toMatchObject({ label: "Next box", ring: true });
    expect(keyItems(r.state()).map((i) => i.id)).toContain("faint");
    r.commands.stepPosition(1);
    expect(r.state().position.current?.id).toBe("box-2");
    const box3 = boxes()[2] as Position;
    const moved = r.state().markers.filter((m) => r.state().nextPosition?.keys.includes(m.key));
    expect(moved.length).toBeGreaterThan(0);
    for (const m of moved) expect(box3.notes.map(cell)).toContain(cell(m));
    r.commands.setShowNext(false);
    expect(r.state().nextPosition?.keys).toEqual([]);
    expect(keyItems(r.state()).map((i) => i.id)).not.toContain("nextPosition");
  });

  it("leaves hidden degrees out of it, sounds only the box on the neck, and keeps both in view", async () => {
    const r = await rig();
    r.commands.auditionLens();
    const alone = r.sink.handedOver().length;
    r.commands.setRoom(8);
    r.commands.setShowNext(true);
    must(r.commands.toggleDegree("b3"));
    const next = r.state().nextPosition;
    for (const m of r.state().markers.filter((x) => next?.keys.includes(x.key))) expect(m.a11yLabel).not.toContain("flat third");
    must(r.commands.toggleDegree("b3"));
    expect(r.state().neck.frets.hiFret).toBeGreaterThanOrEqual((boxes()[1] as Position).hiFret);
    r.commands.auditionLens();
    expect(r.sink.handedOver().length - alone).toBe(alone);
  });

  it("gives a CAGED shape at the nut all its notes an octave up", async () => {
    const r = await rig();
    must(r.commands.setPositionSystem("caged"));
    r.commands.setShowNext(true);
    for (let i = 0; i < 5; i++) {
      const next = r.state().nextPosition;
      const cells = new Set(r.state().markers.filter((m) => next?.keys.includes(m.key)).map(cell));
      // Two notes on each string of a pentatonic shape, less those the two shapes share.
      const shared = r.state().markers.filter((m) => m.tier === "current").length;
      expect(cells.size + shared, `shape ${String(i)}`).toBeGreaterThanOrEqual(18);
      r.commands.stepPosition(1);
    }
  });

  it("says so where there is none, and the switch stays on", () => {
    const words = standingWords({
      message: null,
      intervals: { chips: [], text: "", error: null },
      type: "scale",
      designer: { active: false, notes: [], name: null, alternatives: [], diagram: null },
      detail: { title: "", degrees: [], notes: [], characteristic: [], mood: null, fitsChords: [] },
      hiddenDegrees: [],
      nextPosition: { on: true, word: "box", none: true, outline: [], keys: [] },
    });
    expect(words).toEqual({ text: "There is no next box up the neck", seen: true });
  });
});

describe("finger numbers on triads", () => {
  it("fingers each triad by itself: A major at frets 5, 5, 6 is 1, 1, 2", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "triads", root: A, quality: "maj" }));
    r.session.shell.commands.setLabelMode("finger");
    const labels = new Map(r.state().markers.filter((m) => m.tier === "current").map((m) => [cell(m), m.label]));
    expect([labels.get("1/5"), labels.get("2/5"), labels.get("3/6")]).toEqual(["1", "1", "2"]);
    expect(r.state().fingerKey).toBe(true);
    expect(r.state().bars).toEqual([]);
    const sets: TriadStrings[] = ["all", [2, 3, 4]];
    for (const set of sets) {
      must(r.commands.setStringSet(set));
      for (const m of r.state().markers.filter((x) => x.tier === "current")) expect(m.label, cell(m)).toMatch(/^[0-4]$/);
    }
  });
});

const midi = (v: Voicing): number[] => v.frets.flatMap((f, i) => (f === null ? [] : [(STANDARD.tuning[i] as number) + f]));

describe("lowest note of a chord", () => {
  const names = (r: Rig): string[] => r.state().voicings.map((v) => v.name);
  /** The frets of every shape on offer, read by stepping through them. */
  function shapes(r: Rig): number[][] {
    return r.state().voicings.map((_, i) => {
      r.commands.pickVoicing(i);
      return r.state().markers.filter((m) => m.tier === "current").map((m) => (STANDARD.tuning[m.string - 1] as number) + m.fret);
    });
  }

  it("starts on Root with the shapes as they were", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: A, quality: "maj" }));
    const was = voicings(STANDARD, { root: A, quality: "maj" });
    expect(r.state().lowestNote).toMatchObject({ value: "1", groups: null });
    expect(r.state().lowestNote?.options.map((o) => o.label)).toEqual(["Any", "Root", "3rd", "5th"]);
    expect(r.state().voicings).toHaveLength(was.ok ? was.value.length : 0);
  });

  const cases: [NoteName, ChordQualityId][] = [
    [A, "maj"],
    [A, "m"],
    [{ letter: "C", accidental: 0 }, "7"],
    [{ letter: "F", accidental: 1 }, "maj"],
  ];
  it.each(cases)("has the third lowest in every shape under 3rd (%o %s)", async (root, quality) => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root, quality }));
    must(r.commands.setLowestNote("3"));
    const third = (pc(root) + (CHORDS[quality].intervals[1] as number)) % 12;
    const all = shapes(r);
    expect(all.length).toBeGreaterThan(0);
    for (const notes of all) expect(Math.min(...notes) % 12).toBe(third);
    for (const n of names(r)) expect(n).toContain("/");
  });

  it("lists under Any the sum of the parts, grouped, with slash names", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: A, quality: "maj" }));
    const parts: string[] = [];
    const counts: number[] = [];
    for (const value of ["1", "3", "5"]) {
      must(r.commands.setLowestNote(value));
      const diagrams = r.state().voicings.map((v) => JSON.stringify({ ...v, index: 0, count: 0 }));
      parts.push(...diagrams);
      counts.push(diagrams.length);
    }
    must(r.commands.setLowestNote("any"));
    expect(r.state().voicings.map((v) => JSON.stringify({ ...v, index: 0, count: 0 }))).toEqual(parts);
    expect(r.state().lowestNote?.groups).toEqual([
      { label: "Root", from: 0, count: counts[0] },
      { label: "3rd", from: counts[0], count: counts[1] },
      { label: "5th", from: (counts[0] ?? 0) + (counts[1] ?? 0), count: counts[2] },
    ]);
    expect(new Set(names(r))).toEqual(new Set(["A", "A/C#", "A/E"]));
  });

  it("stays with another root or type, goes back where the type has no such tone, and the chart sets Root", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: A, quality: "maj" }));
    must(r.commands.setLowestNote("3"));
    r.commands.setRoot({ letter: "C", accidental: 0 });
    must(r.commands.setType("m"));
    expect(r.state().lowestNote?.value).toBe("3");
    expect(r.commands.setLowestNote("7").ok).toBe(false);
    must(r.commands.setType("sus4"));
    expect(r.state().lowestNote).toMatchObject({ value: "1" });
    expect(r.state().lowestNote?.options.map((o) => o.label)).toEqual(["Any", "Root", "4th", "5th"]);
    must(r.commands.setType("7"));
    must(r.commands.setLowestNote("7"));
    r.commands.setChordView("chart");
    expect(r.state().chart.every((c) => c.current === null)).toBe(true);
    must(r.commands.showVoicing("7", 0));
    expect(r.state().lowestNote?.value).toBe("1");
  });
});

describe("a press on a root", () => {
  // Frets by string 1 to 6. "low" has A at string 5 open as its lowest note; "holds" has A on string 3 fret 2 above an E.
  const shape = (frets: (number | null)[]): Voicing => ({ frets, fingers: [], barres: [], baseFret: 1, toneRoles: [], omitted: [], source: "generated", difficulty: 0 });
  const open = shape([0, 2, 2, 2, 0, null]);
  const e = shape([5, 5, 6, 7, 7, 5]);
  const high = shape([5, 5, 6, 7, null, null]);

  it("goes to the shape whose lowest note it is", () => {
    expect(shapeForRoot(STANDARD, [open, high, e], 0, { string: 4, fret: 7 })).toBe(1);
  });

  it("takes the nearest in the list of several", () => {
    expect(shapeForRoot(STANDARD, [e, open, e], 2, { string: 6, fret: 5 })).toBe(2);
    expect(shapeForRoot(STANDARD, [open, e, open, open, e], 3, { string: 6, fret: 5 })).toBe(4);
  });

  it("else goes to one that holds it, unless the one in view already does", () => {
    expect(shapeForRoot(STANDARD, [open, e], 0, { string: 1, fret: 5 })).toBe(1);
    expect(shapeForRoot(STANDARD, [e, high], 1, { string: 1, fret: 5 })).toBe(1);
  });

  it("else changes nothing", () => {
    expect(shapeForRoot(STANDARD, [open, e], 0, { string: 1, fret: 17 })).toBe(0);
  });

  it("changes the shape for a root, not for another note, and keeps it in view", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: A, quality: "maj" }));
    r.commands.setRoom(12);
    const list = voicings(STANDARD, { root: A, quality: "maj" });
    if (!list.ok) throw new Error("no voicings");
    // A third sounds and no more.
    expect(r.commands.auditionNote(2, 2)).toBe(false);
    expect(r.state().voicingIndex).toBe(0);
    const before = r.sink.handedOver().length;
    let changed = 0;
    for (let string = 1; string <= 6; string++) {
      for (let fret = 0; fret <= 24; fret++) {
        const n = noteAt(STANDARD, string, fret);
        if (!n.ok || n.value % 12 !== 9) continue;
        const to = shapeForRoot(STANDARD, list.value, r.state().voicingIndex, { string, fret });
        const moves = to !== r.state().voicingIndex;
        expect(r.commands.auditionNote(string, fret)).toBe(moves);
        expect(r.state().voicingIndex).toBe(to);
        if (!moves) continue;
        changed++;
        const { loFret, hiFret } = r.state().neck.frets;
        expect(fret >= loFret && fret <= hiFret, `${String(string)}/${String(fret)} in ${String(loFret)} to ${String(hiFret)}`).toBe(true);
        expect(r.state().markers.some((m) => m.tier === "current" && m.string === string && m.fret === fret)).toBe(true);
      }
    }
    expect(changed).toBeGreaterThan(0);
    expect(r.sink.handedOver().length).toBeGreaterThan(before);
    expect(midi(list.value[0] as Voicing).length).toBeGreaterThan(0);
  });

  it("does nothing more in the chord designer", async () => {
    const r = await rig();
    must(r.commands.setLens({ type: "chord", root: A, quality: "maj" }));
    r.commands.setDesigner(true);
    expect(r.commands.auditionNote(6, 5)).toBe(false);
    expect(r.state().voicingIndex).toBe(0);
  });
});
