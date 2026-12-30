import { describe, expect, it } from "vitest";
import { TONICS } from "../../src/session/music";
import { must, sessionRig, type SessionRig } from "./rig";

/** A session on the player's own progression, with these chords in it, in G major. */
async function own(...names: string[]): Promise<SessionRig> {
  const r = await sessionRig();
  r.session.practice.commands.openOwnProgression();
  for (const name of names) must(r.session.practice.commands.addProgressionChord(name));
  return r;
}
const progression = (r: Pick<SessionRig, "session">) => r.session.practice.getState().strumming.progression;
const boxes = (r: Pick<SessionRig, "session">): string[] => progression(r).boxes.map((b) => `${b.name} ${String(b.bars)}`);

describe("the player's own progression", () => {
  it("is empty the first time, in a key whose chords are on offer, and cannot be started", async () => {
    const r = await own();
    expect(r.session.practice.getState()).toMatchObject({ topic: "progressions", drill: { kind: "strumming", title: "Your progression" } });
    expect(progression(r)).toMatchObject({ presetId: "own", name: "Your progression", chords: [], boxes: [], keyLabel: "G major" });
    expect(progression(r).palette.map((c) => `${c.name} ${c.numeral}`)).toEqual(["G I", "Am ii", "Bm iii", "C IV", "D V", "Em vi", "F#dim vii°"]);
    expect(r.session.practice.getState().drill.problem).not.toBeNull();
  });

  it("takes chords in the key and out of it, a box for each even when it is the same one again, and refuses what is not a chord", async () => {
    const r = await own("G", "Em", "Em", "D7");
    expect(boxes(r)).toEqual(["G 1", "Em 1", "Em 1", "D7 1"]);
    expect(progression(r).chords.map((c) => c.name)).toEqual(["G", "Em", "Em", "D7"]);
    expect(progression(r).boxes.map((b) => [b.from, b.numeral])).toEqual([[0, "I"], [1, "vi"], [2, "vi"], [3, "V7"]]);
    expect(progression(r).boxes.every((b) => b.scales.length > 0)).toBe(true);
    expect(r.session.practice.commands.addProgressionChord("Q9")).toMatchObject({ ok: false });
    expect(r.session.practice.getState().drill.problem).toBeNull();
  });

  it("changes how long a chord lasts, its place and its shape, and takes it out; two of a kind that meet stay two", async () => {
    const r = await own("G", "C", "D", "C");
    const { commands } = r.session.practice;
    must(commands.setProgressionBars(1, 3));
    expect(boxes(r)).toEqual(["G 1", "C 3", "D 1", "C 1"]);
    expect(commands.setProgressionBars(1, 17)).toMatchObject({ ok: false });
    const shape = progression(r).boxes[0]?.shape;
    commands.nextProgressionShape(0);
    expect(progression(r).boxes[0]?.shape).toEqual({ at: ((shape?.at ?? 0) % (shape?.of ?? 1)) + 1, of: shape?.of });
    commands.moveProgressionChord(2, 0);
    expect(boxes(r)).toEqual(["D 1", "G 1", "C 3", "C 1"]);
    commands.removeProgressionChord(1);
    expect(boxes(r)).toEqual(["D 1", "C 3", "C 1"]);
  });

  it("takes a chord in at any place, beside the same chord too", async () => {
    const r = await own("G", "C", "D");
    const { commands } = r.session.practice;
    must(commands.addProgressionChord("Em", 1));
    expect(boxes(r)).toEqual(["G 1", "Em 1", "C 1", "D 1"]);
    must(commands.addProgressionChord("G", 0));
    must(commands.addProgressionChord("C", 2));
    expect(boxes(r)).toEqual(["G 1", "G 1", "C 1", "Em 1", "C 1", "D 1"]);
  });

  it("holds 64 bars and no more", async () => {
    const r = await own("G", "C", "G", "C");
    for (const i of [0, 1, 2, 3]) must(r.session.practice.commands.setProgressionBars(i, 16));
    expect(r.session.practice.commands.addProgressionChord("D")).toMatchObject({ ok: false });
    expect(progression(r).chords).toHaveLength(64);
  });

  it("moves with another note of the key, to every one of them, and turns its chords into those of another mode, with Undo", async () => {
    const r = await own("G", "D", "Em", "C");
    const { commands } = r.session.practice;
    commands.setStrumKey({ letter: "A", accidental: 0 }, "ionian");
    expect(boxes(r)).toEqual(["A 1", "E 1", "F#m 1", "D 1"]);
    commands.setStrumKey({ letter: "A", accidental: 0 }, "aeolian");
    expect(boxes(r)).toEqual(["Am 1", "Em 1", "F 1", "Dm 1"]);
    must(await r.session.shell.commands.undoToast());
    expect(boxes(r)).toEqual(["A 1", "E 1", "F#m 1", "D 1"]);
    commands.setStrumKey({ letter: "A", accidental: 0 }, "aeolian");
    commands.setStrumKey({ letter: "A", accidental: 0 }, "ionian");
    for (const { note } of TONICS) {
      commands.setStrumKey(note, "ionian");
      expect(progression(r).boxes.map((b) => b.numeral)).toEqual(["I", "V", "vi", "IV"]);
    }
  });

  it("begins with the chords of a common one when that is changed, and gives back the one it takes the place of", async () => {
    const r = await own("Am", "F");
    const { commands } = r.session.practice;
    must(commands.setStrumProgression("three-chord"));
    expect(progression(r)).toMatchObject({ ownWaits: true, name: "Three-chord rock" });
    must(commands.addProgressionChord("G"));
    expect(boxes(r)).toEqual(["G 1", "C 1", "D 1", "G 1"]);
    expect(progression(r)).toMatchObject({ presetId: "own", ownWaits: false });
    must(await r.session.shell.commands.undoToast());
    expect(progression(r).presetId).toBe("three-chord");
    must(commands.setStrumProgression("own"));
    expect(boxes(r)).toEqual(["Am 1", "F 1"]);
  });

  it("is cleared, and had back with Undo", async () => {
    const r = await own("Am", "F");
    r.session.practice.commands.clearProgression();
    expect(boxes(r)).toEqual([]);
    must(await r.session.shell.commands.undoToast());
    expect(boxes(r)).toEqual(["Am 1", "F 1"]);
  });

  it("plays from a box, and goes on through a change while it sounds", async () => {
    const r = await own("G", "C", "D");
    const { practice } = r.session;
    practice.commands.setTempo(120);
    must(practice.commands.startProgressionAt(1));
    r.world.seconds(1);
    expect(practice.beat.get().strumChord).toBe(1);
    must(practice.commands.addProgressionChord("Em"));
    r.world.seconds(0.5);
    expect(practice.getState().playing).toBe("strumming");
    expect(practice.beat.get().strumChord).toBe(1);
    // With nothing left there is nothing to play.
    practice.commands.clearProgression();
    r.world.seconds(0.5);
    expect(practice.getState().playing).toBeNull();
  });

  it("is there on the next visit, and saved among the others under the names of its chords", async () => {
    const first = await own("G", "Em", "Em");
    must(first.session.practice.commands.save());
    await first.session.flush();
    const next = await sessionRig({ subjects: first.subjects, storage: first.storage });
    next.session.practice.commands.openOwnProgression();
    expect(boxes(next)).toEqual(["G 1", "Em 1", "Em 1"]);
    const row = next.session.library.getState().rows.find((x) => x.kind === "progression");
    expect(row?.title).toContain("G Em");
    must(await next.session.library.commands.openItem(row?.id ?? ""));
    expect(next.session.shell.getState().screen).toBe("practice");
    expect(boxes(next)).toEqual(["G 1", "Em 1", "Em 1"]);
  });

  it("is saved once, and takes the place of other chords when it opens, which Undo brings back", async () => {
    const r = await own("G", "Em");
    const { practice, library, shell } = r.session;
    must(practice.commands.save());
    must(practice.commands.save());
    // The page says it where Save was, and no message covers it.
    expect(practice.getState().kept).toBe("saved");
    expect(shell.getState().toast).toBeNull();
    expect(library.getState().rows).toHaveLength(1);
    must(practice.commands.addProgressionChord("C"));
    must(await library.commands.openItem(library.getState().rows[0]?.id ?? ""));
    expect(boxes(r)).toEqual(["G 1", "Em 1"]);
    must(await shell.commands.undoToast());
    expect(boxes(r)).toEqual(["G 1", "Em 1", "C 1"]);
  });
});
