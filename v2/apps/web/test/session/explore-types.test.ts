import { describe, expect, it } from "vitest";
import { must, sessionRig } from "./rig";

const C_SHARP = { letter: "C", accidental: 1 } as const;
const D = { letter: "D", accidental: 0 } as const;
const E_FLAT = { letter: "E", accidental: -1 } as const;

/**
 * The root row and the grouped types of Explore (UX-09b): twelve roots in one
 * row, everyday types one tap each, the rest under plain headings, and a type
 * that stays when the root changes.
 */
describe("explore: the root row", () => {
  it("has the twelve roots from C to B, with the usual names: C# and G# minor, Db and Ab major", async () => {
    const { session } = await sessionRig();
    expect(session.explore.getState().rootRow.map((r) => r.label)).toEqual(["C", "C#", "D", "Eb", "E", "F", "F#", "G", "G#", "A", "Bb", "B"]);
    session.explore.commands.setRoot({ letter: "C", accidental: 1 });
    must(session.explore.commands.setType("ionian"));
    expect(session.explore.getState()).toMatchObject({ title: expect.stringContaining("Db major") as string });
    expect(session.explore.getState().rootRow.filter((r) => r.label.length > 1).map((r) => r.label)).toEqual(["Db", "Eb", "F#", "Ab", "Bb"]);
  });

  it("marks the root of the lens on view: the key's note for a scale, the chord's own root for a chord", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const on = (): string[] => session.explore.getState().rootRow.filter((r) => r.on).map((r) => r.label);
    expect(on()).toEqual(["A"]);
    must(commands.setLens({ type: "chord", root: E_FLAT, quality: "m7" }));
    expect(on()).toEqual(["Eb"]);
    must(commands.setLens({ type: "chord", quality: "maj" }));
    expect(on()).toEqual(["A"]);
  });

  it("keeps the type when the root changes: C sharp m7, then D, gives D m7", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "chord", root: C_SHARP, quality: "m7" }));
    commands.setRoot(D);
    expect(session.explore.getState().choice).toEqual({ type: "chord", root: D, quality: "m7" });
    expect(session.explore.getState().title).toMatch(/^Dm7/);
  });

  it("keeps the kind of chord lens, and the chart, when the root changes", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "arpeggio", root: C_SHARP, quality: "m7" }));
    commands.setRoot(D);
    expect(session.explore.getState().choice).toEqual({ type: "arpeggio", root: D, quality: "m7" });
    must(commands.setLens({ type: "chord", root: C_SHARP, quality: "7" }));
    commands.setChordView("chart");
    commands.setRoot(D);
    expect(session.explore.getState().chordView).toBe("chart");
    expect(session.explore.getState().chart[0]?.symbol).toBe("D");
  });

  it("moves a scale to the new root and keeps the scale", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    commands.setRoot(D);
    expect(session.explore.getState().choice).toEqual({ type: "scale", scale: "dorian" });
    expect(session.explore.getState().key.tonic).toEqual(D);
    expect(session.explore.getState().title).toMatch(/^D /);
  });
});

describe("explore: the types", () => {
  it("gives a chord seven everyday types, in order, and the chart for the rest", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setLens({ type: "chord", quality: "maj" }));
    const types = session.explore.getState().types;
    expect(types?.everyday.map((o) => o.label)).toEqual(["major", "minor", "7", "m7", "maj7", "sus4", "dim"]);
    expect(types?.everyday.map((o) => o.value)).toEqual(["maj", "m", "7", "m7", "maj7", "sus4", "dim"]);
    expect(types?.rest).toBe("chart");
    expect(types?.count).toBe(session.explore.getState().qualities.length);
    expect(types?.value).toBe("maj");
  });

  it("gives a scale five everyday names, and the modes and the rest under plain headings", async () => {
    const { session } = await sessionRig();
    const types = session.explore.getState().types;
    expect(types?.everyday.map((o) => o.label)).toEqual(["Major", "Natural minor", "Minor pentatonic", "Major pentatonic", "Blues"]);
    expect(types?.rest).toBe("list");
    const headings = types?.groups.map((g) => g.heading) ?? [];
    expect(headings[0]).toBe("Modes of the major scale");
    expect(headings.length).toBeGreaterThan(2);
    const grouped = types?.groups.flatMap((g) => g.options.map((o) => o.value)) ?? [];
    const everyday = types?.everyday.map((o) => o.value) ?? [];
    expect(grouped.filter((v) => everyday.includes(v))).toEqual([]);
    expect(everyday.length + grouped.length).toBe(types?.count);
    expect(new Set(grouped).size).toBe(grouped.length);
  });

  it("never says Ionian or Aeolian where a person reads it: the word is major or natural minor", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const words = (): string[] => {
      const s = session.explore.getState();
      return [s.title, ...s.picker.scales.map((x) => x.name), ...(s.types?.groups.flatMap((g) => g.options.map((o) => o.label)) ?? []), ...(s.types?.everyday.map((o) => o.label) ?? [])];
    };
    must(commands.setLens({ type: "scale", scale: "aeolian" }));
    expect(session.explore.getState().title).toMatch(/^A natural minor/);
    expect(words().filter((w) => /aeolian|ionian$/i.test(w))).toEqual([]);
    must(commands.setLens({ type: "scale", scale: "ionian" }));
    expect(session.explore.getState().title).toMatch(/^A major/);
    // The rest of a name keeps its own word.
    must(commands.setLens({ type: "scale", scale: "ionian-augmented" }));
    expect(session.explore.getState().title).toMatch(/^A ionian augmented/);
  });

  it("shows another type on the same root, and refuses what is not a type", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "chord", root: E_FLAT, quality: "maj" }));
    must(commands.setType("sus4"));
    expect(session.explore.getState().choice).toEqual({ type: "chord", root: E_FLAT, quality: "sus4" });
    expect(commands.setType("blues")).toMatchObject({ ok: false });
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    must(commands.setType("minor-blues"));
    expect(session.explore.getState().choice).toEqual({ type: "scale", scale: "minor-blues" });
    expect(commands.setType("sus4")).toMatchObject({ ok: false });
    must(commands.setLens({ type: "intervals", degrees: ["1", "3", "5"] }));
    expect(commands.setType("maj")).toMatchObject({ ok: false });
    expect(session.explore.getState().types).toBeNull();
  });

  it("keeps the type of a triads lens inside the types it has", async () => {
    const { session } = await sessionRig();
    must(session.explore.commands.setLens({ type: "triads", quality: "maj" }));
    expect(session.explore.commands.setType("m7")).toMatchObject({ ok: false });
    const types = session.explore.getState().types;
    expect(types?.everyday.map((o) => o.value)).toEqual(["maj", "m", "sus4", "dim"]);
    expect(types?.rest).toBe("list");
  });
});
