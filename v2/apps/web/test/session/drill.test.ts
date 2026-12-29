import { describe, expect, it } from "vitest";
import type { FretEvent, NoteName } from "@gt/contracts";
import { TUNINGS, positions } from "@gt/fretboard";
import { frameAt } from "@gt/lens";
import { pc } from "@gt/theory";
import { drillKeys, drillMade, drillPiece, withNextKey, type Drilled } from "../../src/session/drill";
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

describe("drill: one note", () => {
  it("stays in one part of the neck through all twelve keys, then moves to the next part up", () => {
    const d = made(recipeOf({ kind: "note" }));
    expect(d.keys).toHaveLength(36);
    expect(d.keys.slice(0, 12)).toEqual(["G", "C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "B", "E", "A", "D"]);
    expect(d.keys.slice(12, 24)).toEqual(d.keys.slice(0, 12));
    const { timeline, track } = d.piece;
    expect(timeline.bars).toHaveLength(36);
    expect(timeline.tempo.points[0]?.bpm).toBe(80);
    track.forEach((segment, i) => {
      const [from, to] = ([[0, 5], [5, 9], [9, 14]] as const)[Math.floor(i / 12)] ?? [0, 0];
      const events = inKey(timeline.events, segment.startTick, segment.endTick);
      // On the beat, and never outside its part.
      expect(events).toHaveLength(4);
      expect(events.every((e) => e.midi % 12 === pc(drillKeys("fourths", G)[i % 12] as NoteName))).toBe(true);
      expect(events.every((e) => e.fret >= from && e.fret <= to)).toBe(true);
    });
    expect(new Set(d.where).size).toBe(3);
  });

  it("goes over the places from the lowest string to the highest and back, for as long as the key lasts", () => {
    const d = made(recipeOf({ kind: "note", area: "low" }, { bars: 2 }));
    expect(d.keys).toHaveLength(12);
    expect(d.rhythm).toBe("quarters");
    expect(d.where).toEqual([]);
    const strings = inKey(d.piece.timeline.events, 0, d.piece.track[0]?.endTick ?? 0).map((e) => e.string);
    expect(strings).toHaveLength(8);
    expect(strings.slice(1).every((s, i) => s !== strings[i])).toBe(true);
    expect(strings[0]).toBe(Math.max(...strings));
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
    expect(a.title).toBe("One note, up the neck, in fifths from A");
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

describe("drill: the next key shows with the one that sounds", () => {
  const cells = (list: readonly { string: number; fret: number }[]): Set<string> => new Set(list.map((m) => `${String(m.string)}/${String(m.fret)}`));

  it.each([{ kind: "note" }, { kind: "chord", quality: "maj" }, { kind: "arpeggio", quality: "maj" }, { kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-1" }] as const)("shows both for $kind, from the first key to the last and round again", (thing) => {
    const { piece } = made(recipeOf(thing, { bars: 2 }));
    const at = (key: number): ReturnType<typeof frameAt> => withNextKey(piece, frameAt(piece.timeline, piece.track, piece.resolved, piece.track[key]?.startTick ?? 0, { lookahead: "off" }));
    for (const key of [0, 5, piece.track.length - 1]) {
      const shown = at(key);
      const next = at((key + 1) % piece.track.length);
      const now = cells([...shown.context, ...shown.active]);
      expect(now.size).toBeGreaterThan(0);
      expect(cells(shown.dimmed)).toEqual(new Set([...cells([...next.context, ...next.active])].filter((c) => !now.has(c))));
    }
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
          if (r.ok) expect(r.value.piece.timeline.bars).toHaveLength((thing.kind === "note" ? 36 : 12) * bars);
          else expect(r.message.length).toBeGreaterThan(10);
        }
      }
    }
  });
});
