import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AppState, DecodeResult, Lens, LensBase } from "@gt/contracts";
import { fcParams } from "@gt/testkit";
import { decodeState, encodeState } from "@gt/persistence";

const defaults: AppState = {
  screen: "explore",
  key: { tonic: { letter: "C", accidental: 0 }, mode: "ionian" },
  tuning: [64, 59, 55, 50, 45, 40],
  capo: 0,
  lens: {
    key: { tonic: { letter: "C", accidental: 0 }, mode: "ionian" },
    degreesRelativeTo: "key",
    labels: "degree",
    colorBy: "role",
    ghosts: false,
  },
};

const typical: AppState = {
  screen: "explore",
  key: { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" },
  tuning: [64, 59, 55, 50, 45, 40],
  capo: 0,
  lens: {
    key: { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" },
    scale: "minor-pentatonic",
    position: { system: "box", id: "box-1" },
    degreesRelativeTo: "key",
    labels: "degree",
    colorBy: "role",
    ghosts: true,
  },
  bpm: 100,
};

const letters = ["A", "B", "C", "D", "E", "F", "G"] as const;
const keyModes = [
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
] as const;
const scales = [
  ...keyModes,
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
] as const;
const qualities = [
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
] as const;

const note = fc.record({
  letter: fc.constantFrom(...letters),
  accidental: fc.constantFrom(-2, -1, 0, 1, 2),
});
const key = fc.record({ tonic: note, mode: fc.constantFrom(...keyModes) });
const lensBase = fc.record(
  {
    key,
    scale: fc.constantFrom(...scales),
    chord: fc.record(
      { root: note, quality: fc.constantFrom(...qualities), bass: note },
      { requiredKeys: ["root", "quality"] },
    ),
    position: fc.oneof(
      fc.record({
        system: fc.constant("caged" as const),
        id: fc.constantFrom("C", "A", "G", "E", "D"),
      }),
      fc.record({
        system: fc.constant("3nps" as const),
        id: fc.constantFrom("3nps-1", "3nps-7"),
      }),
      fc.record({
        system: fc.constant("box" as const),
        id: fc.constantFrom("box-1", "box-5"),
      }),
      fc
        .tuple(fc.integer({ min: 0, max: 24 }), fc.integer({ min: 0, max: 24 }))
        .map(([a, b]) => ({
          system: "window" as const,
          loFret: Math.min(a, b),
          hiFret: Math.max(a, b),
        })),
    ),
    degreesRelativeTo: fc.constantFrom("key", "chord"),
    labels: fc.constantFrom("degree", "note", "finger", "none"),
    colorBy: fc.constantFrom("role", "finger", "inversion", "shape"),
    ghosts: fc.boolean(),
    hiddenDegrees: fc.array(fc.integer({ min: 0, max: 11 }), { maxLength: 6 }),
  },
  {
    requiredKeys: ["key", "degreesRelativeTo", "labels", "colorBy", "ghosts"],
  },
) as fc.Arbitrary<LensBase>;
const lens: fc.Arbitrary<Lens> = fc
  .tuple(lensBase, fc.option(lensBase, { nil: undefined }))
  .map(([base, overlay]) => (overlay === undefined ? base : { ...base, overlay }));

const exercise = fc.record({
  pattern: fc.constantFrom(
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
  ),
  rhythm: fc.constantFrom("eighths", "triplets", "sixteenths", "quintuplets", "sextuplets"),
  direction: fc.constantFrom("up", "down", "up-down"),
  accent: fc.constantFrom("beat", "group-start", "string-change", "backbeat", "chord-tones", "none"),
  picking: fc.constantFrom("alternate", "economy"),
  legato: fc.boolean(),
}) as fc.Arbitrary<NonNullable<AppState["exercise"]>>;

const appState: fc.Arbitrary<AppState> = fc
  .record(
    {
      screen: fc.constantFrom("explore", "practice"),
      key,
      tuning: fc.array(fc.integer({ min: 0, max: 127 }), { minLength: 4, maxLength: 8 }),
      capo: fc.integer({ min: 0, max: 24 }),
      lens,
      exercise,
      strumPattern: fc.stringMatching(/^[DU x.|^-]{0,40}$/),
      bpm: fc.integer({ min: 20, max: 400 }),
    },
    { requiredKeys: ["screen", "key", "tuning", "capo", "lens"] },
  )
  .map((s) => s as AppState);

const noPollution = (): void => {
  expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  expect(Object.keys(Object.prototype)).toEqual([]);
};

describe("codec", () => {
  it("PE-1 decodeState(encodeState(s)) equals s for random valid states", () => {
    fc.assert(
      fc.property(appState, (s) => {
        const enc = encodeState(s);
        expect(enc.ok).toBe(true);
        if (!enc.ok) return;
        expect(enc.value.startsWith("v1.")).toBe(true);
        const dec = decodeState(enc.value, defaults);
        expect(dec.warnings).toEqual([]);
        expect(dec.state).toEqual(s);
      }),
      fcParams,
    );
  });

  it("PE-1 example states round-trip", () => {
    for (const s of [typical, defaults]) {
      const enc = encodeState(s);
      expect(enc.ok).toBe(true);
      if (enc.ok) expect(decodeState(enc.value, defaults)).toEqual({ state: s, warnings: [] });
    }
  });

  it("PE-2 an unknown version prefix decodes to defaults with a typed warning", () => {
    for (const text of ["v2.e.C0", "v9.anything", "v0.", "v123.x"]) {
      const r: DecodeResult = decodeState(text, defaults);
      expect(r.state).toEqual(defaults);
      expect(r.warnings).toEqual([{ code: "unknown-version" }]);
    }
  });

  it("PE-3 hostile arbitrary strings decode to defaults, never throw", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.string().map((s) => `v1.${s}`),
          fc.string({ minLength: 3000, maxLength: 6000 }),
          fc.string().map((s) => `<script>${s}</script>`),
          fc.constant("__proto__"),
          fc.json(),
        ),
        (text) => {
          const r = decodeState(text, defaults);
          expect(r.state).toEqual(defaults);
          expect(r.warnings.length).toBeGreaterThan(0);
        },
      ),
      fcParams,
    );
  });

  it("PE-3 hostile inputs of specific shapes never throw and never pollute", () => {
    const hostile: unknown[] = [
      "",
      "x".repeat(100000),
      "v1." + "e.".repeat(5000),
      "v1.<script>alert(1)</script>",
      "<script>alert(1)</script>",
      '{"__proto__":{"polluted":true}}',
      '{"constructor":{"prototype":{"polluted":true}}}',
      "v1.__proto__.constructor.prototype",
      "v1.e.C0.zz.0.0",
      "v1.\u0000.￿",
      null,
      undefined,
      42,
      { screen: "explore" },
      ["v1.e"],
    ];
    for (const text of hostile) {
      const r = decodeState(text as string, defaults);
      expect(r.state).toEqual(defaults);
      expect(r.warnings.length).toBeGreaterThan(0);
      if (typeof text === "string" && text.includes("script")) {
        expect(JSON.stringify(r.warnings)).not.toContain("script");
      }
    }
    noPollution();
  });

  it("PE-3 over-long text yields a too-long warning", () => {
    expect(decodeState("v1." + "a".repeat(2100), defaults).warnings).toEqual([
      { code: "too-long" },
    ]);
  });

  it("PE-3 a bad field falls back to the default for that field with a warning", () => {
    const enc = encodeState({ ...typical, capo: 3 });
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    const parts = enc.value.split(".");
    parts[4] = "99"; // capo field: v1 | screen | key | tuning | capo
    const r = decodeState(parts.join("."), defaults);
    expect(r.state.capo).toBe(defaults.capo);
    expect(r.warnings).toEqual([{ code: "invalid-field", field: "capo" }]);
    expect(r.state.key).toEqual(typical.key);
  });

  it("PE-4 a typical Explore state encodes to under 80 characters", () => {
    const enc = encodeState(typical);
    expect(enc.ok).toBe(true);
    if (!enc.ok) return;
    console.log(`PE-4 encoded length ${enc.value.length}: ${enc.value}`);
    expect(enc.value.length).toBeLessThan(80);
  });

  it("encodeState refuses over about 2,000 characters", () => {
    const r = encodeState({ ...typical, strumPattern: "D".repeat(5000) });
    expect(r).toMatchObject({ ok: false, reason: "too-long" });
  });
});
