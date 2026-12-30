import { describe, expect, it } from "vitest";
import type { ChordQualityId, FretEvent, NoteName, Timeline } from "@gt/contracts";
import { TUNINGS, positions } from "@gt/fretboard";
import { frameAt } from "@gt/lens";
import { pc } from "@gt/theory";
import { TURNS, drillKeys, drillMade, drillPiece, hasShape, withNextKey, type Drilled } from "../../src/session/drill";
import { inChords } from "../../src/session/piece";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { must, sessionRig } from "./rig";
import { instrumentOf } from "../../src/session/core";
import type { DrillThing } from "../../src/session/types";
import type { DrillRecipe } from "../../src/session/storage/types";
import { storedItemOf } from "../../src/session/storage/validate";

const STANDARD = [...TUNINGS.standard.tuning];
const note = (letter: NoteName["letter"], accidental: NoteName["accidental"] = 0): NoteName => ({ letter, accidental });
const C = note("C");
const A = note("A");

function recipeOf(thing: DrillThing, over: Partial<DrillRecipe> = {}): DrillRecipe {
  return { kind: "drill", thing, order: "fourths", start: C, mode: "ionian", bpm: 80, tuning: STANDARD, capo: 0, ...over };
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
    expect(names(drillKeys("fourths", note("C")))).toEqual(["C", "F", "Bb", "Eb", "Ab", "Db", "F#", "B", "E", "A", "D", "G"]);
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

/** What is played in each step, as "string/fret", one entry for a strike. */
function strikes(d: Drilled): string[][] {
  const { timeline, track } = d.piece;
  return track.map((segment) => {
    const at = new Map<number, string[]>();
    for (const e of inKey(timeline.events, segment.startTick, segment.endTick)) at.set(e.tick, [...(at.get(e.tick) ?? []), `${String(e.string)}/${String(e.fret)}`]);
    return [...at.entries()].sort(([x], [y]) => x - y).map(([, cells]) => cells.join(" "));
  });
}

const BEAT = 960;
const UP_THE_NECK: DrillThing[] = [
  { kind: "note", pace: 1 },
  { kind: "chord", quality: "maj", shape: "up", pace: 1 },
  { kind: "arpeggio", quality: "m7", shape: "up", pace: 2 },
  { kind: "scale", scale: "minor-pentatonic", system: "box", position: "up", pace: 2 },
];

describe("drill: every note up the neck", () => {
  it("picks every place of the note once, the open strings too, one at a time from the lowest hand position to the highest", () => {
    const d = made(recipeOf({ kind: "note", pace: 1 }));
    expect(d.keys).toEqual(["C", "F", "Bb", "Eb", "Ab", "Db", "F#", "B", "E", "A", "D", "G"]);
    expect(d.title).toBe("Every note up the neck, cycle 4 from C");
    const played = strikes(d);
    expect(played[0]).toEqual(["5/3", "2/1", "3/5", "6/8", "4/10", "1/8", "5/15", "2/13", "3/17", "6/20", "4/22", "1/20"]);
    // E: the open strings come first, and no two strings sound at once.
    expect(played[8]?.slice(0, 3)).toEqual(["6/0", "4/2", "1/0"]);
    expect(played.flat().every((strike) => !strike.includes(" "))).toBe(true);
  });

  it.each(UP_THE_NECK)("goes on without a pause from the first key to the last: $kind", (thing) => {
    const { timeline, track } = made(recipeOf(thing)).piece;
    const starts = [...new Set(timeline.events.map((e) => e.tick))].sort((x, y) => x - y);
    const gaps = starts.slice(1).map((t, i) => t - (starts[i] ?? t));
    expect(Math.max(...gaps)).toBeLessThanOrEqual(BEAT);
    expect(track.every((segment, i) => i === 0 || segment.startTick === track[i - 1]?.endTick)).toBe(true);
    // The lap ends with its bar.
    expect(track.at(-1)?.endTick).toBe(timeline.endTick);
  });

  it("shows the next note only when it is about to come", () => {
    const { piece } = made(recipeOf({ kind: "note", pace: 1 }));
    const first = piece.track[0];
    if (first === undefined) throw new Error("no key");
    const at = (tick: number): number => withNextKey(piece, frameAt(piece.timeline, piece.track, piece.resolved, tick, { lookahead: "off" })).dimmed.length;
    expect(at(0)).toBe(0);
    expect(at(first.endTick - 3 * BEAT)).toBeGreaterThan(8);
  });
});

describe("drill: notes on one string", () => {
  it("has a new note on every beat, all on the string that was chosen", () => {
    const d = made(recipeOf({ kind: "note", string: 6, pace: 1 }));
    expect(strikes(d).flat()).toEqual(["6/8", "6/1", "6/6", "6/11", "6/4", "6/9", "6/2", "6/7", "6/0", "6/5", "6/10", "6/3"]);
    expect(d.piece.timeline.bars).toHaveLength(3);
    expect(d.title).toBe("Notes on the low E string, cycle 4 from C");
  });
});

describe("drill: chords", () => {
  it("plays the five CAGED shapes up the neck in each key, a beat each", () => {
    const d = made(recipeOf({ kind: "chord", quality: "maj", shape: "up", pace: 1 }));
    expect(d.keys).toHaveLength(60);
    expect(d.keys.slice(3, 7)).toEqual(["C", "C", "F", "F"]);
    expect(d.where.slice(0, 5)).toEqual(["C shape", "A shape", "G shape", "E shape", "D shape"]);
    expect(d.diagrams).toHaveLength(60);
    expect(d.piece.timeline.bars).toHaveLength(15);
  });

  it("moves one barre shape along the string of its root, never as an open chord", () => {
    const low = (d: Drilled): (string | undefined)[] => strikes(d).map((s) => s[0]?.split(" ").sort().at(-1));
    expect(low(made(recipeOf({ kind: "chord", quality: "maj", shape: "E", pace: 1 })))).toEqual(["6/8", "6/1", "6/6", "6/11", "6/4", "6/9", "6/2", "6/7", "6/12", "6/5", "6/10", "6/3"]);
    expect(low(made(recipeOf({ kind: "chord", quality: "m7", shape: "A", pace: 1 })))[9]).toBe("5/12");
  });

  it.each(["up", "E", "A"] as const)("goes through one kind after another, a lap of the keys each, in the right notes: %s", (shape) => {
    const d = made(recipeOf({ kind: "chord", quality: "maj", shape, turn: true, pace: 1 }));
    expect(new Set(d.keys).size).toBe(12 * TURNS[shape].length);
    const tones: Partial<Record<ChordQualityId, number[]>> = { maj: [0, 4, 7], "7": [0, 4, 7, 10], m: [0, 3, 7], m7: [0, 3, 7, 10], maj7: [0, 4, 7, 11], "7sus4": [0, 5, 7, 10], m7b5: [0, 3, 6, 10] };
    d.piece.track.forEach((segment) => {
      const chord = segment.lens.chord;
      if (chord === undefined) throw new Error("no chord");
      const want = new Set((tones[chord.quality] ?? []).map((n) => (pc(chord.root) + n) % 12));
      const events = inKey(d.piece.timeline.events, segment.startTick, segment.endTick);
      expect(events.length).toBeGreaterThan(2);
      expect(events.every((e) => want.has(e.midi % 12))).toBe(true);
    });
  });

  it("strums a chord on each of its beats, and in the nearest shapes stays near the chord before", () => {
    const d = made(recipeOf({ kind: "chord", quality: "9", shape: "near", pace: 4 }));
    expect(d.piece.timeline.bars).toHaveLength(12);
    expect(strikes(d).every((s) => s.length === 4 && new Set(s).size === 1)).toBe(true);
  });

  it("offers a shape only for the kinds of chord that have it, and says what to choose for the others", () => {
    const inst = instrumentOf(STANDARD, 0);
    if (inst === undefined) throw new Error("no instrument");
    expect([hasShape(inst, "m7b5", "A"), hasShape(inst, "9", "E"), hasShape(inst, "9", "near")]).toEqual([true, false, true]);
    const r = drillMade(recipeOf({ kind: "chord", quality: "9", shape: "up", pace: 1 }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/Choose Nearest/);
  });
});

describe("drill: arpeggios and scales", () => {
  it("goes up and back down one shape in each key", () => {
    const d = made(recipeOf({ kind: "arpeggio", quality: "m7", shape: "E", pace: 2 }));
    expect(d.title).toBe("m7 arpeggios, E shape, cycle 4 from C");
    const [first] = strikes(d);
    expect(first?.slice(0, 2)).toEqual(["6/8", "6/11"]);
    expect(first).toEqual([...(first ?? [])].reverse());
  });

  it("goes up one position and down the next, up the whole neck in each key", () => {
    const d = made(recipeOf({ kind: "scale", scale: "minor-pentatonic", system: "box", position: "up", pace: 2 }));
    expect(d.keys.slice(0, 6)).toEqual(["C", "C", "C", "C", "C", "F"]);
    expect(d.where.slice(0, 5)).toEqual(["Box 3", "Box 4", "Box 5", "Box 1", "Box 2"]);
    d.piece.track.slice(0, 5).forEach((segment, i) => {
      const pitches = inKey(d.piece.timeline.events, segment.startTick, segment.endTick).map((e) => e.midi);
      const up = [...pitches].sort((x, y) => x - y);
      expect(pitches).toEqual(i % 2 === 0 ? up : up.reverse());
    });
  });

  it("keeps one position in every key when one is chosen", () => {
    const inst = instrumentOf(STANDARD, 0);
    if (inst === undefined) throw new Error("no instrument");
    const d = made(recipeOf({ kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-1", pace: 2 }, { order: "half-steps", start: A, mode: "aeolian" }));
    expect(d.keys).toEqual(["A", "Bb", "B", "C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab"]);
    expect(d.title).toBe("Minor pentatonic, box 1, in half steps from A");
    d.piece.track.forEach((_, i) => {
      const box = positions(inst, drillKeys("half-steps", A)[i] as NoteName, "minor-pentatonic", "box");
      const cells = box.ok ? (box.value.find((p) => p.id === "box-1")?.notes ?? []) : [];
      expect(d.piece.resolved[i]?.length).toBe(cells.length);
    });
  });

  it("refuses what has no shapes or positions, in words that name the ones there are", () => {
    const message = (thing: DrillThing): string => {
      const r = drillMade(recipeOf(thing));
      return r.ok ? "" : r.message;
    };
    expect(message({ kind: "arpeggio", quality: "sus2", shape: "up", pace: 2 })).toMatch(/Choose major, minor/);
    expect(message({ kind: "scale", scale: "ionian", system: "box", position: "box-1", pace: 2 })).toMatch(/five boxes.*Choose another/);
    expect(message({ kind: "scale", scale: "minor-pentatonic", system: "box", position: "box-9", pace: 2 })).toMatch(/Choose one of Box 1, Box 2/);
  });
});

describe("drill: the blues lick", () => {
  it("is one bar in each key, in the same place against the root, in notes of the blues scale", () => {
    const d = made(recipeOf({ kind: "lick" }, { mode: "aeolian" }));
    expect(d.piece.timeline.bars).toHaveLength(12);
    d.piece.track.forEach((segment, i) => {
      const root = pc(drillKeys("fourths", C)[i] as NoteName);
      const events = inKey(d.piece.timeline.events, segment.startTick, segment.endTick);
      expect(events.every((e) => [0, 3, 5, 6, 7, 10].includes((e.midi - root + 12) % 12))).toBe(true);
      expect(((events.at(-1)?.midi ?? 0) - root) % 12).toBe(0);
    });
  });
});

describe("drill: the next key shows with the one that sounds", () => {
  const cells = (list: readonly { string: number; fret: number }[]): Set<string> => new Set(list.map((m) => `${String(m.string)}/${String(m.fret)}`));

  it.each([{ kind: "note", string: 5, pace: 1 }, { kind: "chord", quality: "maj", shape: "up", pace: 1 }, { kind: "arpeggio", quality: "maj", shape: "E", pace: 2 }, { kind: "scale", scale: "minor-pentatonic", system: "box", position: "up", pace: 2 }] as const)("shows both for $kind, from the first key to the last and round again", (thing) => {
    const { piece } = made(recipeOf(thing));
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
    const recipe = recipeOf({ kind: "chord", quality: "m7", shape: "near", pace: 4 }, { order: "fifths" });
    const item = storedItemOf({ kind: "exercise", id: "d1", title: "Minor sevenths", addedOn: "2026-12-21", recipe });
    expect(item).toMatchObject({ kind: "exercise", recipe });
    // One kept before there was a choice of shape and pace still opens.
    expect(storedItemOf({ kind: "exercise", id: "d1", title: "Minor sevenths", addedOn: "2026-12-21", recipe: { ...recipe, thing: { kind: "chord", quality: "m7" }, bars: 2 } })).toMatchObject({ recipe });
    const piece = drillPiece(recipe, "Minor sevenths");
    expect(piece.ok).toBe(true);
    for (const bad of [{ ...recipe, order: "sevenths" }, { ...recipe, thing: { kind: "scale", scale: "x" } }, { ...recipe, start: "G" }]) {
      expect(storedItemOf({ kind: "exercise", id: "d1", title: "x", addedOn: "2026-12-21", recipe: bad })).toBeUndefined();
    }
    expect(storedItemOf({ kind: "progression", id: "d1", title: "x", addedOn: "2026-12-21", recipe })).toBeUndefined();
  });

  it("opens again from the library in the player, with its twelve keys, and is listed with the exercises", async () => {
    const storage = createMemoryStorage();
    const recipe = recipeOf({ kind: "note", pace: 1 }, { bpm: 90 });
    await storage.putItem({ kind: "exercise", id: "drill-1", title: "Every note", addedOn: "2026-12-21", recipe });
    const r = await sessionRig({ storage });
    expect(r.session.library.getState().rows[0]).toMatchObject({ id: "drill-1", kind: "exercise", title: "Every note" });
    must(await r.session.library.commands.openItem("drill-1"));
    expect(r.session.play.getState()).toMatchObject({ status: "ready", kind: "exercise", itemId: "drill-1" });
    expect(r.session.play.getState().transport?.tempo).toBe(90);
  });
});

describe("the fingers of a chord", () => {
  it("are on the neck what they are in its box", () => {
    const { piece, diagrams } = made(recipeOf({ kind: "chord", quality: "maj", shape: "up", pace: 1 }));
    expect(diagrams.length).toBe(piece.track.length);
    piece.track.forEach(({ startTick, endTick }, i) => {
      const box = new Map(diagrams[i]?.dots.map((d) => [d.string, d.finger]));
      for (const e of piece.timeline.events) if (e.tick >= startTick && e.tick < endTick && e.fret > 0) expect(e.finger, `${String(i)}, string ${String(e.string)}`).toBe(box.get(e.string));
    });
  });
});

describe("the fingers of a chord in a song", () => {
  it("are those of the whole shape when it is picked", () => {
    const struck = [[[5, 0], [4, 2], [3, 2]], [[2, 2]], [[3, 2]], [[1, 0]], [[1, 5]]] as const;
    const notes = struck.flatMap((group, tick) => group.map(([string, fret]) => ({ tick, string, fret, finger: 2, fingerSource: "inferred", fingerConfidence: 0.9 })));
    const groups = struck.map((_, tick) => ({ tick, bar: 0, events: notes.flatMap((n, i) => (n.tick === tick ? [i] : [])) }));
    const { events } = inChords({ instrument: instrumentOf(STANDARD, 0), events: notes, groups } as unknown as Timeline);
    // The last note is out of the chord: it keeps the finger it had.
    expect(events.map((e) => [e.string, e.finger])).toEqual([[5, 0], [4, 1], [3, 2], [2, 3], [3, 2], [1, 0], [1, 2]]);
  });
});
