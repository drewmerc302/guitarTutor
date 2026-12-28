import type { ChordQualityId, ScaleId } from "@gt/contracts";
import { CHORDS, SCALES } from "@gt/theory";
import { describe, expect, it } from "vitest";
import { dotLine, lensLine, typeLine } from "../../src/screens/explore/helpLines";
import { keyItems, type KeyItemId } from "../../src/screens/explore/words";
import { CHORD_LINES, DOT_LINES, SCALE_LINES } from "../../src/session/glossary";
import { must, sessionRig } from "../session/rig";

/** Every item of the key: a `Record`, so that a new id does not compile until it is here. */
const EVERY: Record<KeyItemId, true> = {
  root: true,
  chordTone: true,
  scaleTone: true,
  outside: true,
  "inversion:0": true,
  "inversion:1": true,
  "inversion:2": true,
  a: true,
  b: true,
  both: true,
  faint: true,
  pick: true,
  fingers: true,
  nextPosition: true,
  colorNote: true,
};

describe("the lines of the help sheet", () => {
  it("has one for every item the key can show, on a scale and on an arpeggio", () => {
    for (const id of Object.keys(EVERY) as KeyItemId[]) {
      for (const type of ["scale", "arpeggio"] as const) expect(dotLine(id, type), id).toBeTruthy();
    }
  });

  it("reads the faint notes and the pick order by the lens", () => {
    expect(dotLine("faint", "scale")).toBe(DOT_LINES.faintScale);
    expect(dotLine("faint", "arpeggio")).toBe(DOT_LINES.faintArpeggio);
    expect(dotLine("pick", "arpeggio")).toBe(DOT_LINES.pickOrder);
  });

  it("has a line for each item of the key of every lens", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    const seen = (): void => {
      const state = session.explore.getState();
      for (const item of keyItems(state)) expect(dotLine(item.id, state.type), item.id).toBeTruthy();
      expect(lensLine(state)).toBeTruthy();
    };
    const root = { letter: "A", accidental: 0 } as const;
    for (const type of ["chord", "arpeggio", "triads"] as const) {
      must(commands.setLens({ type, root, quality: "maj" }));
      seen();
    }
    must(commands.setLens({ type: "intervals", degrees: ["1", "3", "5"] }));
    seen();
    must(commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
    seen();
    must(commands.setOverlay({ type: "chord", root, quality: "maj" }));
    seen();
  });

  it("says what the lens on view is", async () => {
    const { session } = await sessionRig();
    const { commands } = session.explore;
    must(commands.setLens({ type: "scale", scale: "dorian" }));
    expect(lensLine(session.explore.getState())).toBe(SCALE_LINES.dorian);
    must(commands.setLens({ type: "triads", quality: "m" }));
    expect(lensLine(session.explore.getState())).toBe(CHORD_LINES.m);
  });

  it("gives a line for every type a list can offer", () => {
    for (const id of Object.keys(SCALES) as ScaleId[]) expect(typeLine("scale", id), id).toBe(SCALE_LINES[id]);
    for (const q of Object.keys(CHORDS) as ChordQualityId[]) {
      for (const type of ["chord", "arpeggio", "triads"] as const) expect(typeLine(type, q), q).toBe(CHORD_LINES[q]);
    }
    expect(typeLine("intervals", "1")).toBeUndefined();
  });
});
