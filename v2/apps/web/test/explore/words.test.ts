import { describe, expect, it } from "vitest";
import { designerWords, keyItems, positionWords } from "../../src/screens/explore/words";
import { must, sessionRig } from "../session/rig";

const A = { letter: "A", accidental: 0 } as const;

describe("what the chord designer says", () => {
  const notes = (n: number): { string: number; fret: number }[] => Array.from({ length: n }, (_, i) => ({ string: i + 1, fret: 2 }));

  it("asks for a note first, then another, then names the chord", () => {
    expect(designerWords({ notes: [], name: null, alternatives: [] })).toEqual({ headline: "Tap notes on the neck", detail: "One note on each string" });
    expect(designerWords({ notes: notes(1), name: null, alternatives: [] })).toEqual({ headline: "Add another note", detail: null });
    expect(designerWords({ notes: notes(3), name: "C", alternatives: [] })).toEqual({ headline: "C", detail: null });
  });

  it("gives the other names of the same notes", () => {
    expect(designerWords({ notes: notes(4), name: "Am7", alternatives: ["C6", "Am7/E"] })).toEqual({ headline: "Am7", detail: "Also C6, Am7/E" });
  });

  it("says so when the notes make no chord, and what to do", () => {
    expect(designerWords({ notes: notes(4), name: null, alternatives: [] })).toEqual({ headline: "No chord matches", detail: "Move a note or add one" });
  });

  it("calls two notes a start, not a failure, unless they were named", () => {
    expect(designerWords({ notes: notes(2), name: null, alternatives: [] }).headline).toBe("Add another note");
    expect(designerWords({ notes: notes(2), name: "A5", alternatives: [] }).headline).toBe("A5");
  });
});

describe("what the position stepper says", () => {
  it("names the box and counts it", async () => {
    const { session } = await sessionRig();
    expect(positionWords(session.explore.getState().position)).toEqual({ kind: "many", label: "Box 1", count: "1 of 5" });
  });

  it("says so for the whole neck, and for a lens that has no positions", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setPositionSystem("whole"));
    expect(positionWords(session.explore.getState().position)).toEqual({ kind: "whole", label: "Whole neck", count: null });
    const none = { ...session.explore.getState().position, system: "box" as const, current: null, index: 0, count: 0 };
    expect(positionWords(none)).toEqual({ kind: "none", label: "No positions to show", count: null });
  });

  it("gives a single position without a count", async () => {
    const { session } = await sessionRig();
    const state = session.explore.getState().position;
    expect(positionWords({ ...state, count: 1, index: 1 })).toEqual({ kind: "one", label: "Box 1", count: null });
  });
});

describe("what the key under the neck lists", () => {
  it("names the roles that are on the neck, in the order root, chord tone, scale tone", async () => {
    const { session } = await sessionRig();
    const labels = (): string[] => keyItems(session.explore.getState()).map((i) => i.label);
    // The rest of the scale, faint round the position, comes last (an earlier version of this test had no such note).
    expect(labels()).toEqual(["Root", "Scale tone", "Rest of the scale"]);
    expect(keyItems(session.explore.getState()).map((i) => i.faint === true)).toEqual([false, false, true]);
    must(session.explore.commands.setPositionSystem("whole"));
    expect(labels()).toEqual(["Root", "Scale tone"]);
    must(session.explore.commands.setPositionSystem("box"));
    must(session.explore.commands.setLens({ type: "arpeggio", root: A, quality: "m7" }));
    expect(labels().at(-1)).toBe("Rest of the arpeggio");
    must(session.explore.commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
    must(session.explore.commands.setLens({ type: "chord", root: A, quality: "m7" }));
    // Notes of the other voicings are dimmed and are not in the key.
    expect(labels()).toEqual(["Root", "Chord tone"]);
  });

  it("names the inversions of triads that are compared, and the roles when they are not", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setLens({ type: "triads", root: A, quality: "maj" }));
    expect(keyItems(session.explore.getState()).map((i) => i.label)).toEqual(["Root position", "First inversion", "Second inversion"]);
    session.explore.commands.setCompareInversions(false);
    expect(keyItems(session.explore.getState()).map((i) => i.label)).toEqual(["Root", "Chord tone"]);
  });

  it("names the two lenses of an overlay and where they meet", async () => {
    const { session } = await sessionRig();
    // A major chord has a note (C sharp) that the minor pentatonic has not, so the three inks all print: on the whole neck, as a box may not reach one.
    must(session.explore.commands.setPositionSystem("whole"));
    must(session.explore.commands.setOverlay({ type: "chord", root: A, quality: "maj" }));
    const s = session.explore.getState();
    const items = keyItems(s);
    expect(s.overlay?.title).toBeTruthy();
    expect(items.map((i) => i.label)).toEqual([s.detail.title, s.overlay?.title, "Both"]);
    expect(items.map((i) => i.membership)).toEqual(["a", "b", "both"]);
  });

  it("lists the rest of the scale last, in an overlay too, where the faint notes are the first pattern's", async () => {
    const { session } = await sessionRig();
    session.explore.commands.setRoom(12);
    must(session.explore.commands.setOverlay({ type: "chord", root: A, quality: "m7" }));
    const items = keyItems(session.explore.getState());
    expect(items.at(-1)).toMatchObject({ label: "Rest of the scale", faint: true });
    expect(items.slice(0, -1).every((i) => i.membership !== undefined)).toBe(true);
  });

  it("leaves out a lens that has no note on the neck", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setOverlay({ type: "scale", scale: "minor-pentatonic" }));
    const s = session.explore.getState();
    // The same scale laid over itself: every note is in both (and the faint rest of it has no ink of its own).
    expect(keyItems(s).filter((i) => i.faint !== true).map((i) => i.membership)).toEqual(["both"]);
  });
});
