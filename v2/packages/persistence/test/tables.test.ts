import { describe, expect, it } from "vitest";
import * as tables from "../src/tables";
import { MAX_INDEX_CHARS } from "../src/tables";
import { isIsoDate } from "../src/validate";

/**
 * Frozen v1 URL vocabularies. The codec writes list indices, so these exact
 * literals are part of the link format: members may only be appended (extend
 * both the table and the literal here), never reordered or inserted.
 */
const FROZEN: Record<string, readonly (string | number)[]> = {
  LETTERS: ["A", "B", "C", "D", "E", "F", "G"],
  ACCIDENTALS: [-2, -1, 0, 1, 2],
  KEY_MODES: [
    "ionian",
    "dorian",
    "phrygian",
    "lydian",
    "mixolydian",
    "aeolian",
    "locrian",
    "melodic-minor",
    "dorian-b2",
    "lydian-augmented",
    "lydian-dominant",
    "mixolydian-b6",
    "locrian-natural-2",
    "altered",
    "harmonic-minor",
    "locrian-natural-6",
    "ionian-augmented",
    "dorian-sharp-4",
    "phrygian-dominant",
    "lydian-sharp-2",
    "ultralocrian",
    "harmonic-major",
    "dorian-b5",
    "phrygian-b4",
    "lydian-b3",
    "mixolydian-b2",
    "lydian-augmented-sharp-2",
    "locrian-bb7",
    "double-harmonic",
    "hungarian-minor",
  ],
  SCALES: [
    "ionian",
    "dorian",
    "phrygian",
    "lydian",
    "mixolydian",
    "aeolian",
    "locrian",
    "melodic-minor",
    "dorian-b2",
    "lydian-augmented",
    "lydian-dominant",
    "mixolydian-b6",
    "locrian-natural-2",
    "altered",
    "harmonic-minor",
    "locrian-natural-6",
    "ionian-augmented",
    "dorian-sharp-4",
    "phrygian-dominant",
    "lydian-sharp-2",
    "ultralocrian",
    "harmonic-major",
    "dorian-b5",
    "phrygian-b4",
    "lydian-b3",
    "mixolydian-b2",
    "lydian-augmented-sharp-2",
    "locrian-bb7",
    "double-harmonic",
    "hungarian-minor",
    "major-pentatonic",
    "minor-pentatonic",
    "major-blues",
    "minor-blues",
    "whole-tone",
    "diminished-half-whole",
    "diminished-whole-half",
    "augmented",
    "hirajoshi",
    "in-sen",
    "bebop-dominant",
  ],
  QUALITIES: [
    "maj",
    "m",
    "dim",
    "aug",
    "sus2",
    "sus4",
    "5",
    "6",
    "m6",
    "6/9",
    "7",
    "maj7",
    "m7",
    "m7b5",
    "dim7",
    "mMaj7",
    "9",
    "maj9",
    "m9",
    "11",
    "m11",
    "13",
    "add9",
    "madd9",
    "7sus4",
    "7b9",
    "7#9",
    "7#11",
    "7b13",
    "7alt",
  ],
  POSITION_SYSTEMS: ["caged", "3nps", "box", "window", "diagonal", "blues"],
  DEGREES_RELATIVE: ["key", "chord"],
  LABELS: ["degree", "note", "finger", "none"],
  COLOR_BYS: ["role", "finger", "inversion", "shape"],
  PATTERNS: [
    "straight",
    "double-pick",
    "groups-of-3",
    "groups-of-4",
    "groups-of-5",
    "groups-of-6",
    "thirds",
    "fourths",
    "diatonic-triads",
    "string-skip",
    "one-per-string",
    "spider",
  ],
  RHYTHMS: ["eighths", "triplets", "sixteenths", "quintuplets", "sextuplets", "quarters"],
  DIRECTIONS: ["up", "down", "up-down"],
  ACCENTS: ["beat", "group-start", "string-change", "backbeat", "chord-tones", "none"],
  PICKINGS: ["alternate", "economy"],
  LOOKAHEADS: ["off", "next", "bar"],
  CAMERAS: ["follow", "full"],
  DEPICTIONS: ["across", "along"],
  ORIENTATIONS: ["horizontal", "vertical"],
  HANDEDNESS: ["right", "left"],
};

describe("index tables are append-only", () => {
  it("every exported list table is pinned by a literal here", () => {
    const exported = Object.entries(tables)
      .filter(([, v]) => Array.isArray(v))
      .map(([k]) => k)
      .sort();
    expect(exported).toEqual(Object.keys(FROZEN).sort());
  });

  for (const [name, frozen] of Object.entries(FROZEN)) {
    it(`${name} matches its frozen v1 contents exactly`, () => {
      const live = (tables as unknown as Record<string, readonly unknown[]>)[name];
      expect(live).toEqual(frozen);
    });
  }

  it("every table fits in MAX_INDEX_CHARS base-36 characters", () => {
    for (const [name, list] of Object.entries(FROZEN)) {
      expect(list.length, name).toBeLessThanOrEqual(36 ** MAX_INDEX_CHARS);
    }
  });
});

describe("isIsoDate", () => {
  it("accepts real dates including leap days", () => {
    for (const d of ["2026-01-31", "2026-02-28", "2024-02-29", "2000-02-29", "0001-01-01"]) {
      expect(isIsoDate(d), d).toBe(true);
    }
  });

  it("rejects impossible dates and malformed text", () => {
    for (const d of [
      "2026-02-31",
      "2026-02-29",
      "1900-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "2026-01-00",
      "0000-01-01",
      "2026-1-1",
      "20260101",
      "",
    ]) {
      expect(isIsoDate(d), d).toBe(false);
    }
    expect(isIsoDate(20260101)).toBe(false);
  });
});
