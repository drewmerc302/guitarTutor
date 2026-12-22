import { describe, expect, it } from "vitest";
import type { FretEvent, NoteName } from "@gt/contracts";
import { TUNINGS, noteMap, positions } from "@gt/fretboard";
import { frameAt } from "@gt/lens";
import { pc } from "@gt/theory";
import { NEXT_KEY_BEATS, drillKeys, drillMade, drillPiece, withNextKey, type Drilled } from "../../src/session/drill";
import type { PreparedPiece } from "../../src/session/host/protocol";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { must, sessionRig } from "./rig";
import { instrumentOf } from "../../src/session/core";
import type { DrillThing } from "../../src/session/types";
import type { DrillRecipe } from "../../src/session/storage/types";
import { storedItemOf } from "../../src/session/storage/validate";

const STANDARD = [...TUNINGS.standard.tuning];
const note = (letter: NoteName["letter"], accidental: NoteName["accidental"] = 0): NoteName => ({ letter, accidental });
const G = note("G");
const A = note("A");

function recipeOf(thing: DrillThing, over: Partial<DrillRecipe> = {}): DrillRecipe {
  return { kind: "drill", thing, order: "fourths", bars: 1, start: G, mode: "ionian", bpm: 80, tuning: STANDARD, capo: 0, ...over };
}

function made(recipe: DrillRecipe): Drilled {
  const r = drillMade(recipe);
  if (!r.ok) throw new Error(`not made: ${r.message}`);
  return r.value;
}

/** The notes of the events that start inside a key's bars. */
function inKey(events: readonly FretEvent[], from: number, to: number): FretEvent[] {
  return events.filter((e) => e.tick >= from && e.tick < to);
}

const names = (keys: readonly NoteName[]): string[] => keys.map((k) => `${k.letter}${k.accidental === 1 ? "#" : k.accidental === -1 ? "b" : ""}`);

describe("drill: the keys", () => {
  it("goes round in fourths from the owner's own list, in fifths the other way, and in half steps", () => {
    expect(names(drillKeys("fourths", note("C")))).toEqual(["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "B", "E", "A", "D", "G"]);
    expect(names(drillKeys("fifths", note("C")))).toEqual(["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"]);
    expect(names(drillKeys("half-steps", note("E")))).toEqual(["E", "F", "Gb", "G", "Ab", "A", "Bb", "B", "C", "Db", "D", "Eb"]);
  });

  it("starts on the key as it was given, spelled as given, and ends one step short of coming round", () => {
    const sharp = drillKeys("fourths", note("F", 1));
    expect(names(sharp)[0]).toBe("F#");
    expect(new Set(sharp.map(pc)).size).toBe(12);
    for (const order of ["fourths", "fifths", "half-steps"] as const) {
      for (const letter of ["A", "C", "E"] as const) expect(new Set(drillKeys(order, note(letter)).map(pc)).size).toBe(12);
    }
  });
});

describe("drill: one note everywhere", () => {
  it("makes twelve keys of one bar, each lighting every place its note has on the neck, low to high, at 80 bpm", () => {
    const d = made(recipeOf({ kind: "note" }));
    expect(d.keys).toEqual(["G", "C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "B", "E", "A", "D"]);
    const { timeline, track, resolved } = d.piece;
    expect(timeline.bars).toHaveLength(12);
    expect(track).toHaveLength(12);
    expect(timeline.tempo.points[0]?.bpm).toBe(80);
    const inst = instrumentOf(STANDARD, 0);
    if (inst === undefined) throw new Error("no instrument");
    track.forEach((segment, i) => {
      expect(segment.startTick).toBe(timeline.bars[i]?.startTick);
      expect(segment.endTick).toBe(timeline.bars[i]?.endTick);
      expect(segment.title).toBe(d.keys[i]);
      const key = drillKeys("fourths", G)[i] as NoteName;
      const events = inKey(timeline.events, segment.startTick, segment.endTick);
      const places = noteMap(inst, [pc(key)]);
      expect(places.ok && events.length === places.value.length).toBe(true);
      expect(events.every((e) => e.midi % 12 === pc(key))).toBe(true);
      expect(events.map((e) => e.midi)).toEqual([...events.map((e) => e.midi)].sort((a, b) => a - b));
      // The neck shows the same places as context.
      expect(resolved[i]?.length).toBe(events.length);
    });
  });

  it("plays the places in whole bars at the slowest of eighths, triplets and sixteenths that holds them", () => {
    const one = made(recipeOf({ kind: "note" }));
    expect(["triplets", "sixteenths"]).toContain(one.rhythm);
    expect(one.upAndBack).toBe(false);
    const two = made(recipeOf({ kind: "note" }, { bars: 2 }));
    expect(two.rhythm).toBe("eighths");
    expect(two.piece.timeline.bars).toHaveLength(24);
    // Four bars: the places twice over.
    const four = made(recipeOf({ kind: "note" }, { bars: 4 }));
    const first = inKey(four.piece.timeline.events, 0, four.piece.track[0]?.endTick ?? 0);
    expect(first).toHaveLength(2 * (inKey(two.piece.timeline.events, 0, two.piece.track[0]?.endTick ?? 0).length));
  });

  it("shows the whole neck for one note, and leaves the camera to the player for the rest", () => {
    expect(made(recipeOf({ kind: "note" })).camera).toBe("full");
    expect(made(recipeOf({ kind: "chord", quality: "7" })).camera).toBeNull();
  });

  it("makes the same piece from the same recipe", () => {
    const a = made(recipeOf({ kind: "note" }, { order: "fifths", start: A }));
    const b = made(recipeOf({ kind: "note" }, { order: "fifths", start: A }));
    expect(b.piece.timeline.events).toEqual(a.piece.timeline.events);
    expect(b.keys).toEqual(a.keys);
    expect(a.title).toBe("One note everywhere, in fifths from A");
  });
});

describe("drill: a kind of chord", () => {
  it("strums one voicing of the chord in each key for two bars, dominant sevenths in fifths", () => {
    const d = made(recipeOf({ kind: "chord", quality: "7" }, { order: "fifths", bars: 2 }));
    expect(d.keys).toEqual(["G7", "D7", "A7", "E7", "B7", "F#7", "Db7", "Ab7", "Eb7", "Bb7", "F7", "C7"]);
    expect(d.piece.timeline.bars).toHaveLength(24);
    expect(d.rhythm).toBeNull();
    const inst = instrumentOf(STANDARD, 0);
    if (inst === undefined) throw new Error("no instrument");
    d.piece.track.forEach((segment, i) => {
      const events = inKey(d.piece.timeline.events, segment.startTick, segment.endTick);
      expect(events.length).toBeGreaterThan(2);
      const tones = new Set([0, 4, 7, 10].map((n) => (pc(drillKeys("fifths", G)[i] as NoteName) + n) % 12));
      expect(events.every((e) => tones.has(e.midi % 12))).toBe(true);
    });
  });

  it("chooses each voicing near the one before, coming back to the first", () => {
    const d = made(recipeOf({ kind: "chord", quality: "7" }, { order: "fifths", bars: 1 }));
    const middle = d.piece.track.map((segment) => {
      const frets = inKey(d.piece.timeline.events, segment.startTick, segment.endTick).map((e) => e.fret).filter((f) => f > 0);
      return frets.reduce((a, b) => a + b, 0) / Math.max(1, frets.length);
    });
    middle.forEach((m, i) => expect(Math.abs(m - (middle[(i + 1) % middle.length] ?? m))).toBeLessThanOrEqual(8));
  });

  it("refuses a chord this tuning cannot play, and says what to choose instead", () => {
    const r = drillMade(recipeOf({ kind: "chord", quality: "13" }, { tuning: [55, 50, 45, 40] }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/Choose another/);
  });
});

describe("drill: an arpeggio", () => {
  it("plays the shape of the arpeggio in each key that lies nearest the one before, up and back down", () => {
    const d = made(recipeOf({ kind: "arpeggio", quality: "m7" }, { order: "half-steps", bars: 2, start: A }));
    expect(d.keys).toHaveLength(12);
    expect(d.keys[0]).toBe("Am7");
    expect(d.upAndBack).toBe(true);
    const means = d.piece.track.map((segment, i) => {
      const events = inKey(d.piece.timeline.events, segment.startTick, segment.endTick);
      const tones = new Set([0, 3, 7, 10].map((n) => (pc(drillKeys("half-steps", A)[i] as NoteName) + n) % 12));
      expect(events.every((e) => tones.has(e.midi % 12))).toBe(true);
      return events.reduce((a, e) => a + e.fret, 0) / events.length;
    });
    means.slice(1).forEach((m, i) => expect(Math.abs(m - (means[i] ?? m))).toBeLessThan(7));
  });

  it("refuses an arpeggio of a kind that has no shapes, in words that name the ones that do", () => {
    const r = drillMade(recipeOf({ kind: "arpeggio", quality: "sus2" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/Choose major, minor/);
  });
});

describe("drill: a position of a scale", () => {
  const inst = instrumentOf(STANDARD, 0);

  it("plays box 1 of A minor pentatonic in every key, in half steps, with the same shape each time", () => {
    if (inst === undefined) throw new Error("no instrument");
    const d = made(recipeOf({ kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-1" }, { order: "half-steps", bars: 2, start: A, mode: "aeolian" }));
    expect(d.keys).toEqual(["A", "Bb", "B", "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab"]);
    expect(d.upAndBack).toBe(true);
    expect(d.rhythm).toBe("triplets");
    expect(d.title).toBe("Minor pentatonic, box 1, in half steps from A");
    d.piece.track.forEach((segment, i) => {
      const key = drillKeys("half-steps", A)[i] as NoteName;
      const box = positions(inst, key, "minor-pentatonic", "box");
      const cells = new Set((box.ok ? (box.value.find((p) => p.id === "box-1")?.notes ?? []) : []).map((n) => `${n.string}:${n.fret}`));
      const events = inKey(d.piece.timeline.events, segment.startTick, segment.endTick);
      expect(events.length).toBeGreaterThan(10);
      expect(events.every((e) => cells.has(`${e.string}:${e.fret}`))).toBe(true);
      // The neck shows the box and nothing else of the key.
      expect(d.piece.resolved[i]?.length).toBe(cells.size);
    });
  });

  it("goes up only when up and back would not fit the bar", () => {
    const d = made(recipeOf({ kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-1" }, { bars: 1, start: A, mode: "aeolian" }));
    expect(d.upAndBack).toBe(false);
    const events = inKey(d.piece.timeline.events, 0, d.piece.track[0]?.endTick ?? 0);
    expect(events.map((e) => e.midi)).toEqual([...events.map((e) => e.midi)].sort((a, b) => a - b));
  });

  it("refuses a way of cutting the neck the scale does not have, and names the ways it has", () => {
    const r = drillMade(recipeOf({ kind: "scale", scale: "ionian", system: "box", position: "box-1" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/five boxes.*Choose another/);
  });

  it("refuses a position that is not there, and names the ones that are", () => {
    const r = drillMade(recipeOf({ kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-9" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/Choose one of Box 1, Box 2/);
  });

  it("refuses more notes than a key's bars hold, and says how many bars to choose", () => {
    const thing: DrillThing = { kind: "scale", scale: "ionian", system: "3nps", position: "3nps-1" };
    const one = drillMade(recipeOf(thing, { bars: 1 }));
    expect(one.ok).toBe(false);
    if (!one.ok) expect(one.message).toMatch(/2 or 4 bars/);
    expect(drillMade(recipeOf(thing, { bars: 2 })).ok).toBe(true);
  });
});

describe("drill: the next key shows faintly before the change", () => {
  const piece = ((): PreparedPiece => {
    let kept: PreparedPiece | undefined;
    return new Proxy({} as PreparedPiece, { get: (_, key) => (kept ??= made(recipeOf({ kind: "note" }, { bars: 2 })).piece)[key as keyof PreparedPiece] });
  })();
  const frameAtTick = (tick: number): ReturnType<typeof frameAt> => frameAt(piece.timeline, piece.track, piece.resolved, tick, { lookahead: "off" });

  it("adds the next key's places, faint, in the last two beats of a key, and not before", () => {
    const end = piece.track[0]?.endTick ?? 0;
    const early = frameAtTick(end - (NEXT_KEY_BEATS + 1) * piece.timeline.ppq);
    expect(withNextKey(piece, early)).toBe(early);
    const late = frameAtTick(end - piece.timeline.ppq);
    const shown = withNextKey(piece, late);
    expect(shown.dimmed.length).toBe(piece.resolved[1]?.length);
    expect(shown.dimmed.every((m) => m.tier === "dimmed")).toBe(true);
    expect(shown.context).toBe(late.context);
    expect(shown.title).toBe("G");
  });

  it("goes back to the first key after the last, and leaves the count-in alone", () => {
    const last = piece.track.length - 1;
    const end = piece.track[last]?.endTick ?? 0;
    const shown = withNextKey(piece, frameAtTick(end - piece.timeline.ppq));
    expect(shown.dimmed.length).toBe(piece.resolved[0]?.length);
    const before = frameAtTick(-1);
    expect(withNextKey(piece, before)).toBe(before);
  });

  it("gives the same faint markers each time, so that nothing is drawn again for them", () => {
    const end = piece.track[0]?.endTick ?? 0;
    const a = withNextKey(piece, frameAtTick(end - 100));
    const b = withNextKey(piece, frameAtTick(end - 50));
    expect(b.dimmed).toBe(a.dimmed);
  });
});

describe("drill: kept in the library", () => {
  it("is kept with the exercises, opens again from its recipe, and is refused when what is stored makes no sense", () => {
    const recipe = recipeOf({ kind: "chord", quality: "m7" }, { bars: 2, order: "fifths" });
    const item = storedItemOf({ kind: "exercise", id: "d1", title: "Minor sevenths", addedOn: "2026-12-21", recipe });
    expect(item).toMatchObject({ kind: "exercise", recipe: { kind: "drill", bars: 2, order: "fifths" } });
    const piece = drillPiece(recipe, "Minor sevenths");
    expect(piece.ok).toBe(true);
    for (const bad of [{ ...recipe, bars: 3 }, { ...recipe, order: "sevenths" }, { ...recipe, thing: { kind: "scale", scale: "x" } }, { ...recipe, start: "G" }]) {
      expect(storedItemOf({ kind: "exercise", id: "d1", title: "x", addedOn: "2026-12-21", recipe: bad })).toBeUndefined();
    }
    expect(storedItemOf({ kind: "progression", id: "d1", title: "x", addedOn: "2026-12-21", recipe })).toBeUndefined();
  });

  it("opens again from the library in the player, with its twelve keys, and is listed with the exercises", async () => {
    const storage = createMemoryStorage();
    const recipe = recipeOf({ kind: "note" }, { bars: 2, bpm: 90 });
    await storage.putItem({ kind: "exercise", id: "drill-1", title: "Every note", addedOn: "2026-12-21", recipe });
    const r = await sessionRig({ storage });
    expect(r.session.library.getState().rows[0]).toMatchObject({ id: "drill-1", kind: "exercise", title: "Every note" });
    must(await r.session.library.commands.openItem("drill-1"));
    expect(r.session.play.getState()).toMatchObject({ status: "ready", kind: "exercise", itemId: "drill-1" });
    expect(r.session.play.getState().transport?.tempo).toBe(90);
  });

  it("makes something of every kind of drill in every order and every bar count, or says why not", () => {
    const things: DrillThing[] = [
      { kind: "note" },
      { kind: "chord", quality: "maj" },
      { kind: "arpeggio", quality: "7" },
      { kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-3" },
    ];
    for (const thing of things) {
      for (const order of ["fourths", "fifths", "half-steps"] as const) {
        for (const bars of [1, 2, 4] as const) {
          const r = drillMade(recipeOf(thing, { order, bars }));
          // A note, a chord and an arpeggio are always playable at 2 bars or more.
          if (thing.kind !== "scale" && bars >= 2) expect(r.ok).toBe(true);
          if (r.ok) expect(r.value.piece.timeline.bars).toHaveLength(12 * bars);
          else expect(r.message.length).toBeGreaterThan(10);
        }
      }
    }
  });
});
