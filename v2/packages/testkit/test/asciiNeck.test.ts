import type { ActiveMarker, ContextMarker, DegreeLabel, FretboardFrame, Instrument } from "@gt/contracts";
import { describe, expect, it } from "vitest";
import { asciiNeck } from "../src/index";

const instrument: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };

const ctx = (string: number, fret: number, degree: DegreeLabel): ContextMarker => ({
  string,
  fret,
  role: "scaleTone",
  tier: "current",
  labels: { degree, note: "?" },
});

const frame = (over: Partial<FretboardFrame>): FretboardFrame => ({
  tick: 0,
  seconds: 0,
  segment: 0,
  title: "t",
  context: [],
  visiting: [],
  active: [],
  upcoming: [],
  dimmed: [],
  suppressed: [],
  bar: { index: 0, beat: 1 },
  camera: { loFret: 7, hiFret: 11 },
  ...over,
});

const bendMarker: ActiveMarker = {
  eventId: "2880/3",
  string: 3,
  fret: 9,
  via: "pick",
  progress: 0.5,
  pitchOffset: 1.5,
  bend: {
    phase: "rising",
    target: 2,
    ghost: { string: 3, fret: 11, label: "5" },
    amount: "full",
  },
  labels: { degree: "4", note: "E", sounding: "4" },
  flags: {} as ActiveMarker["flags"],
};

describe("asciiNeck", () => {
  it("matches the 03 section 12 example character for character", () => {
    const context: ContextMarker[] = [
      ctx(1, 7, "1"),
      ctx(1, 10, "b3"),
      ctx(2, 7, "5"),
      ctx(2, 10, "b7"),
      ctx(3, 7, "b3"),
      ctx(3, 9, "4"),
      ctx(3, 11, "5"),
      ctx(4, 7, "b7"),
      ctx(4, 9, "1"),
      ctx(5, 7, "4"),
      ctx(5, 9, "5"),
      ctx(6, 7, "1"),
      ctx(6, 10, "b3"),
    ];
    const f = frame({
      tick: 2880,
      title: "B minor pentatonic, box 1 (E shape)",
      context,
      suppressed: [{ string: 4, fret: 9 }],
      active: [bendMarker],
      bar: { index: 0, beat: 4 },
    });
    const expected = [
      "tick 2880  bar 1 beat 4.0  B minor pentatonic, box 1 (E shape)",
      "        7     8     9     10    11",
      "e |--1--|-----|-----|--b3-|-----|",
      "B |--5--|-----|-----|--b7-|-----|",
      "G |--b3-|-----|-[4]>|-----|-(5)-|   bend 1.50 of 2.00, rising",
      "D |--b7-|-----|-- --|-----|-----|   (1 suppressed)",
      "A |--4--|-----|--5--|-----|-----|",
      "E |--1--|-----|-----|--b3-|-----|",
    ].join("\n");
    expect(asciiNeck(f, instrument)).toBe(expected);
  });

  it("uses the note name for string 1 when it is not the lowest string's pitch class", () => {
    const out = asciiNeck(frame({}), { tuning: [62, 57, 53, 48], capo: 0, frets: 12 });
    expect(out.split("\n")[2]?.startsWith("D |")).toBe(true);
  });

  it("lets an active marker win a cell over context", () => {
    const f = frame({ context: [ctx(3, 9, "4")], active: [{ ...bendMarker, bend: undefined }] });
    const g = asciiNeck(f, instrument).split("\n")[4] ?? "";
    expect(g).toContain("-[4]-");
  });

  it("renders one row per string for a 7-string instrument", () => {
    const out = asciiNeck(frame({}), { tuning: [64, 59, 55, 50, 45, 40, 35], capo: 0, frets: 24 });
    expect(out.split("\n")).toHaveLength(2 + 7);
  });

  it("emits no bend note when the bend origin is outside the camera", () => {
    const f = frame({ active: [{ ...bendMarker, fret: 3 }] });
    expect(asciiNeck(f, instrument)).not.toContain("bend");
  });

  it("renders a dimmed marker when no other marker occupies the cell", () => {
    const f = frame({ dimmed: [{ ...ctx(1, 8, "5"), tier: "dimmed" }] });
    expect(asciiNeck(f, instrument).split("\n")[2]).toBe("e |-----|--5--|-----|-----|-----|");
  });

  it("counts only suppressed markers drawn as the blank cell", () => {
    const f = frame({
      context: [ctx(4, 9, "1"), ctx(4, 8, "5")],
      suppressed: [
        { string: 4, fret: 9 },
        { string: 4, fret: 8 },
      ],
      active: [{ ...bendMarker, string: 4, fret: 9, bend: undefined }],
    });
    const row = asciiNeck(f, instrument).split("\n")[5] ?? "";
    expect(row).toContain("(1 suppressed)");
  });
});
