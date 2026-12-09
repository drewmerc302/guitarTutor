import { describe, expect, it } from "vitest";
import * as alphaTab from "@coderline/alphatab";
import { importModel } from "../src/adapter.js";
import { expectOk, firstTrack, trackNotes } from "./helpers.js";

describe("bend kind from points", () => {
  it("IM-12 a Custom bend with points (0, 0), (30, 4), (60, 0) imports as bendRelease with a three-point curve", () => {
    const settings = new alphaTab.Settings();
    const model = alphaTab.importer.ScoreLoader.loadAlphaTex(
      ["\\tuning (E4 B3 G3 D3 A2 E2)", "9.3{be bend (0 0 60 4)}.1"].join("\n"),
      settings,
    );
    const note = model.tracks[0]?.staves[0]?.bars[0]?.voices[0]?.beats[0]?.notes[0];
    if (note === undefined) throw new Error("test model has no note");
    note.bendType = alphaTab.model.BendType.Custom;
    note.bendPoints = [
      new alphaTab.model.BendPoint(0, 0),
      new alphaTab.model.BendPoint(30, 4),
      new alphaTab.model.BendPoint(60, 0),
    ];
    const { score } = expectOk(importModel(model, "alphatex", {}));
    const bent = trackNotes(firstTrack(score)).filter((n) => n.bend !== undefined);
    expect(bent).toHaveLength(1);
    expect(bent[0]?.bend).toEqual({
      kind: "bendRelease",
      points: [
        { at: 0, semitones: 0 },
        { at: 0.5, semitones: 2 },
        { at: 1, semitones: 0 },
      ],
    });
  });
});
