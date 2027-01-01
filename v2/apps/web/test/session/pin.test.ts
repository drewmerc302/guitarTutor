import { describe, expect, it } from "vitest";
import { readShapes } from "../../src/session/shapes";
import { must, sessionRig, type SessionRig } from "./rig";

const note = (letter: "A" | "B" | "C" | "D" | "E" | "F" | "G", accidental: -1 | 0 | 1 = 0) => ({ letter, accidental }) as const;
const progression = (r: Pick<SessionRig, "session">) => r.session.practice.getState().strumming.progression;

/** A diagram as it is written in text, the lowest string first: "x 9 7 7 7 8". */
function written(d: ReturnType<typeof progression>["boxes"][number]["diagram"]): string {
  if (d === null) return "none";
  const fret = (string: number): string => {
    if (d.muted.includes(string)) return "x";
    if (d.open.includes(string)) return "0";
    const rows = [...d.dots.filter((x) => x.string === string).map((x) => x.row), ...d.barres.filter((b) => string <= Math.max(b.fromString, b.toString) && string >= Math.min(b.fromString, b.toString)).map((b) => b.row)];
    return String(Math.max(...rows) + d.baseFret - 1);
  };
  return [6, 5, 4, 3, 2, 1].map(fret).join(" ");
}
const shapes = (r: Pick<SessionRig, "session">): Record<string, string> => Object.fromEntries(progression(r).boxes.map((b) => [b.name, written(b.diagram)]));

/** D7 with its third lowest, x 9 7 7 7 8, on the page of the chords. */
async function onD7(): Promise<SessionRig> {
  const r = await sessionRig();
  const { explore, practice } = r.session;
  practice.commands.openTopic("chords");
  must(explore.commands.showChord("D7"));
  must(explore.commands.setLowestNote("3"));
  const at = explore.getState().voicings.findIndex((d) => written(d) === "x 9 7 7 7 8");
  expect(at).toBeGreaterThanOrEqual(0);
  explore.commands.pickVoicing(at);
  return r;
}

/** The same in the progression of this name. */
async function playedIn(name: string): Promise<SessionRig> {
  const r = await onD7();
  const fit = r.session.practice.commands.progressionsWithChord().find((f) => f.name === name);
  if (fit === undefined) throw new Error(`no ${name}`);
  must(r.session.practice.commands.playChordIn(fit));
  return r;
}

describe("the progressions with a chord in them", () => {
  it("are every common one in each key that has it, one of each first, with the step it has there and the shapes round it", async () => {
    const r = await onD7();
    const fits = r.session.practice.commands.progressionsWithChord();
    expect(fits.map((f) => `${f.steps.join(" ")} ${f.name}`)).toEqual([
      "V7 Jazz two-five-one in G",
      "V7 Jazz turnaround in G",
      "I7 Twelve-bar blues in D",
      "I7 Twelve-bar blues, quick change in D",
      "V7 Minor blues in G",
      "IV7 Dorian vamp in A",
      "V7 Jazz two-five-one in G minor",
      "IV7 Twelve-bar blues in A",
      "IV7 Twelve-bar blues, quick change in A",
      "bVI7 Minor blues in F#",
      "V7 Twelve-bar blues in G",
      "V7 Twelve-bar blues, quick change in G",
    ]);
    const turnaround = fits.find((f) => f.name === "Jazz turnaround in G");
    expect(turnaround?.chords.map((c) => [c.name, written(c.diagram), c.held])).toEqual([
      ["Gmaj7", "x 10 9 7 7 7", false],
      ["Em7", "x 7 9 7 8 7", false],
      ["Am7", "x x 7 9 8 8", false],
      ["D7", "x 9 7 7 7 8", true],
    ]);
  });

  it("are none for a chord that no common one has, and for a scale", async () => {
    const r = await onD7();
    must(r.session.explore.commands.showChord("Dsus4"));
    expect(r.session.practice.commands.progressionsWithChord()).toEqual([]);
    r.session.practice.commands.openTopic("scales");
    expect(r.session.practice.commands.progressionsWithChord()).toEqual([]);
  });

  it("open on the page of the progressions in the shapes that the list showed, with the chord pinned", async () => {
    const r = await playedIn("Jazz turnaround in G");
    expect(r.session.practice.getState().topic).toBe("progressions");
    expect(progression(r)).toMatchObject({ presetId: "jazz-turnaround", keyLabel: "G major", pinned: "D7", area: { from: 7, to: 9 }, startAt: 0 });
    expect(shapes(r)).toEqual({ Gmaj7: "x 10 9 7 7 7", Em7: "x 7 9 7 8 7", Am7: "x x 7 9 8 8", D7: "x 9 7 7 7 8" });
    expect(progression(r).boxes.map((b) => b.pinned)).toEqual([false, false, false, true]);
    const blues = await playedIn("Twelve-bar blues in A");
    expect(shapes(blues)).toEqual({ A7: "x x 7 9 8 9", D7: "x 9 7 7 7 8", E7: "x 7 9 7 9 7" });
    expect(progression(blues).boxes.filter((b) => b.name === "D7").every((b) => b.pinned)).toBe(true);
  });
});

describe("a pinned shape", () => {
  it("is pinned from a box, keeps the others near it, and comes off with Unpin or another part of the neck", async () => {
    const r = await sessionRig();
    const { commands } = r.session.practice;
    commands.openTopic("progressions");
    must(commands.setStrumProgression("three-chord"));
    commands.setStrumKey(note("G"), "ionian");
    must(commands.setProgressionShapes({ area: "middle" }));
    const before = shapes(r);
    must(commands.pinProgressionShape(1));
    expect(progression(r)).toMatchObject({ pinned: "C", presetId: "three-chord" });
    expect(shapes(r).C).toBe(before.C);
    expect(Object.values(shapes(r)).every((s) => !s.split(" ").includes("0"))).toBe(true);
    commands.unpinProgressionShape();
    expect(progression(r)).toMatchObject({ pinned: null, shapes: { area: "middle" }, area: { from: 5, to: 9 } });
    expect(shapes(r)).toEqual(before);
    must(commands.pinProgressionShape(0));
    must(commands.setProgressionShapes({ area: "low" }));
    expect(progression(r).pinned).toBeNull();
    expect(commands.pinProgressionShape(9)).toMatchObject({ ok: false });
  });

  it("slides along with the key, by the nearer way, and back again", async () => {
    const r = await playedIn("Jazz turnaround in G");
    const { commands } = r.session.practice;
    const was = shapes(r);
    commands.setStrumKey(note("A"), "ionian");
    expect(progression(r).pinned).toBe("E7");
    expect(shapes(r).E7).toBe("x 11 9 9 9 10");
    commands.setStrumKey(note("F"), "ionian");
    expect(shapes(r).C7).toBe("x 7 5 5 5 6");
    commands.setStrumKey(note("G"), "ionian");
    expect(shapes(r)).toEqual(was);
  });

  it("comes off, and says so, where its chord is not in the new progression or its open strings cannot move", async () => {
    const r = await playedIn("Jazz turnaround in G");
    const { practice, shell } = r.session;
    must(practice.commands.setStrumProgression("three-chord"));
    expect(progression(r)).toMatchObject({ pinned: null, area: { from: 1, to: 5 } });
    expect(shell.getState().toast?.text).toBe("No D7 in these chords, so it is no longer pinned");
    must(practice.commands.pinProgressionShape(0));
    // Beside an open chord the others are the open ones that players know.
    expect(shapes(r)).toEqual({ G: "3 2 0 0 0 3", C: "x 3 2 0 1 0", D: "x x 0 2 3 2" });
    practice.commands.setStrumKey(note("A"), "ionian");
    expect(progression(r).pinned).toBeNull();
    expect(shell.getState().toast?.text).toBe("The pinned G cannot move to this key, so it is no longer pinned");
    must(await shell.commands.undoToast());
    expect(progression(r)).toMatchObject({ pinned: "G", keyLabel: "G major" });
  });

  it("stays through changes of the other boxes, goes with its own last box, and is back with Undo", async () => {
    const r = await playedIn("Jazz turnaround in G");
    const { practice, shell } = r.session;
    practice.commands.nextProgressionShape(1);
    expect(progression(r)).toMatchObject({ presetId: "own", pinned: "D7" });
    expect(shapes(r).D7).toBe("x 9 7 7 7 8");
    must(practice.commands.addProgressionChord("C"));
    expect(progression(r).pinned).toBe("D7");
    const was = shapes(r);
    practice.commands.removeProgressionChord(3);
    expect(progression(r).pinned).toBeNull();
    must(await shell.commands.undoToast());
    expect(progression(r).pinned).toBe("D7");
    expect(shapes(r)).toEqual(was);
  });

  it("is there on the next visit and in what was saved, and is not in force in a tuning where it is another chord", async () => {
    const first = await playedIn("Jazz turnaround in G");
    must(first.session.practice.commands.save());
    const was = shapes(first);
    await first.session.flush();
    const next = await sessionRig({ subjects: first.subjects, storage: first.storage });
    next.session.practice.commands.openTopic("progressions");
    const row = next.session.library.getState().rows.find((x) => x.kind === "progression");
    must(next.session.practice.commands.setStrumProgression("three-chord"));
    must(await next.session.library.commands.openItem(row?.id ?? ""));
    expect(shapes(next)).toEqual(was);
    expect(progression(next).pinned).toBe("D7");
    next.session.shell.commands.setCapo(2);
    expect(progression(next).pinned).toBeNull();
    next.session.shell.commands.setCapo(0);
    expect(progression(next).pinned).toBe("D7");
  });

  it("is read back as it was kept, and left out where it makes no sense", () => {
    const how = { as: "full", strings: [4, 3, 2], area: "low" };
    const pin = { chord: "D7", frets: [8, 7, 7, 7, 9, null] };
    expect(readShapes({ ...how, pin })).toEqual({ ...how, pin });
    for (const bad of [{ chord: "Q", frets: pin.frets }, { chord: "D7", frets: [99, 7] }, { chord: "D7" }, "D7", null]) expect(readShapes({ ...how, pin: bad })).toEqual(how);
  });
});
