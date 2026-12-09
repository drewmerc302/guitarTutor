import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import type { Instrument, PitchClass } from "@gt/contracts";
import { TUNINGS, fretsFor, makeInstrument, noteAt, noteMap } from "../../src/instrument/index.js";

function build(tuning: number[], capo = 0, frets = 24): Instrument {
  const r = makeInstrument(tuning, capo, frets);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}
function std(capo = 0): Instrument {
  return build(TUNINGS.standard.tuning, capo);
}
function midiAt(inst: Instrument, s: number, f: number): number {
  const r = noteAt(inst, s, f);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

describe("instrument", () => {
  test("NK-IN-1 standard tuning string 1 fret 0 is MIDI 64, string 6 fret 0 is MIDI 40", () => {
    const inst = std();
    expect(midiAt(inst, 1, 0)).toBe(64);
    expect(midiAt(inst, 6, 0)).toBe(40);
  });

  test("NK-IN-2 capo 2: noteAt(string 6, fret 0) is MIDI 42", () => {
    expect(midiAt(std(2), 6, 0)).toBe(42);
  });

  test("NK-IN-3 noteMap for {A,C,D,E,G} over frets 5 to 8 gives the 12 notes of box 1", () => {
    const r = noteMap(std(), [9, 0, 2, 4, 7], { loFret: 5, hiFret: 8 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const got = r.value.map((n) => `${n.string}:${n.fret}`).sort();
    const want = [
      [6, 5],
      [6, 8],
      [5, 5],
      [5, 7],
      [4, 5],
      [4, 7],
      [3, 5],
      [3, 7],
      [2, 5],
      [2, 8],
      [1, 5],
      [1, 8],
    ]
      .map(([s, f]) => `${s}:${f}`)
      .sort();
    expect(got).toEqual(want);
  });

  test("NK-IN-4 a 7-string instrument reports 7 strings and string 7 is MIDI 35", () => {
    const inst = build(TUNINGS["seven-string-standard"].tuning);
    expect(inst.tuning.length).toBe(7);
    expect(midiAt(inst, 7, 0)).toBe(35);
  });

  test("NK-IN-5 drop D changes only string 6", () => {
    const a = TUNINGS.standard.tuning;
    const b = TUNINGS["drop-d"].tuning;
    expect(b.length).toBe(a.length);
    const diff = a.map((_, i) => i + 1).filter((s) => a[s - 1] !== b[s - 1]);
    expect(diff).toEqual([6]);
    expect(b[5]).toBe(38);
  });

  test("failures are typed results", () => {
    expect(makeInstrument([64, 59, 55], 0, 24)).toMatchObject({ ok: false, reason: "string-count-out-of-range" });
    expect(makeInstrument([64, 59, 55, 50], -1, 24)).toMatchObject({ ok: false, reason: "capo-out-of-range" });
    expect(makeInstrument([64, 59, 55, 50], 0, 25)).toMatchObject({ ok: false, reason: "fret-count-out-of-range" });
    expect(makeInstrument([64, 59, 55, 200], 0, 24)).toMatchObject({ ok: false, reason: "invalid-tuning" });
    expect(noteAt(std(), 7, 0)).toMatchObject({ ok: false, reason: "string-out-of-range" });
    expect(noteAt(std(), 1, 25)).toMatchObject({ ok: false, reason: "fret-out-of-range" });
    expect(fretsFor(std(), 0, 0)).toMatchObject({ ok: false, reason: "string-out-of-range" });
  });

  const presets = Object.values(TUNINGS);
  const arbCase = fc
    .tuple(
      fc.constantFrom(...presets),
      fc.integer({ min: 0, max: 12 }),
      fc.integer({ min: 0, max: 24 }),
      fc.nat(),
    )
    .map(([p, capo, fret, k]) => ({ p, capo, fret, string: (k % p.tuning.length) + 1 }));

  test("property: noteAt = tuning[string-1] + capo + fret", () => {
    fc.assert(
      fc.property(arbCase, ({ p, capo, fret, string }) => {
        const inst = build(p.tuning, capo);
        expect(midiAt(inst, string, fret)).toBe((p.tuning[string - 1] as number) + capo + fret);
      }),
      fcParams,
    );
  });

  test("property: fretsFor returns exactly the frets whose noteAt has that pitch class", () => {
    fc.assert(
      fc.property(arbCase, fc.integer({ min: 0, max: 11 }), ({ p, capo, string }, pcv) => {
        const inst = build(p.tuning, capo);
        const r = fretsFor(inst, string, pcv as PitchClass);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const expected: number[] = [];
        for (let f = 0; f <= inst.frets; f++) if (midiAt(inst, string, f) % 12 === pcv) expected.push(f);
        expect(r.value).toEqual(expected);
      }),
      fcParams,
    );
  });
});

describe("TUNINGS immutability", () => {
  test("mutating a bundled preset throws and later calls are unaffected", () => {
    expect(() => (TUNINGS.standard.tuning as number[]).push(1)).toThrow();
    expect(() => ((TUNINGS.standard.tuning as number[])[0] = 0)).toThrow();
    expect(() => ((TUNINGS.standard as { name: string }).name = "x")).toThrow();
    expect(() => ((TUNINGS as Record<string, unknown>).standard = null)).toThrow();
    const inst = std();
    expect(inst.tuning).toEqual([64, 59, 55, 50, 45, 40]);
    inst.tuning[0] = 1;
    expect(TUNINGS.standard.tuning[0]).toBe(64);
  });
});
