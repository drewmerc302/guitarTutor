import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import type { Key } from "@gt/contracts";
import { sliceBars, trackInstrument, validate } from "../src/index.js";
import { WHOLE, beat, beatAt, firstTrack, instrument, makeScore, masterBar, note, randomScore } from "./helpers.js";

const std = instrument();

/** Four bars, each one whole note on string 2 fret 5; bar b is tied from bar b-1 for b = 1, 2, 3. */
function tiedFour() {
  const bars = [0, 1, 2, 3].map((b) => [
    [
      beat(0, WHOLE, [
        note(std, 2, 5, b === 0 ? {} : { tieFrom: { bar: b - 1, voice: 0, beat: 0, string: 2 } }),
      ]),
    ],
  ]);
  return makeScore(bars);
}

describe("sliceBars", () => {
  test("SC-7 sliceBars keeps ties that start inside the slice and trims those that start before it", () => {
    const score = tiedFour();
    const r = sliceBars(score, 1, 3);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const out = r.value;
    expect(firstTrack(out).bars).toHaveLength(3);
    expect(out.masterBars).toHaveLength(3);
    // Source bar 1 was tied from bar 0, which is outside the slice: the tie is trimmed.
    const first = beatAt(out, 0, 0, 0).notes[0];
    expect(first?.tieFrom).toBeUndefined();
    expect(first).toMatchObject({ string: 2, fret: 5, midi: 64 });
    // Source bars 2 and 3 are tied from bars 1 and 2, inside the slice: kept, renumbered.
    expect(beatAt(out, 1, 0, 0).notes[0]?.tieFrom).toEqual({ bar: 0, voice: 0, beat: 0, string: 2 });
    expect(beatAt(out, 2, 0, 0).notes[0]?.tieFrom).toEqual({ bar: 1, voice: 0, beat: 0, string: 2 });
    expect(validate(out)).toEqual([]);
  });

  test("SC-7 a slice that starts on the tied bar's origin keeps the whole chain; a one-bar slice has no ties", () => {
    const score = tiedFour();
    const head = sliceBars(score, 0, 1);
    expect(head.ok && beatAt(head.value, 1, 0, 0).notes[0]?.tieFrom).toEqual({ bar: 0, voice: 0, beat: 0, string: 2 });
    const one = sliceBars(score, 2, 2);
    expect(one.ok && beatAt(one.value, 0, 0, 0).notes[0]?.tieFrom).toBeUndefined();
    expect(one.ok && validate(one.value)).toEqual([]);
  });

  test("sliceBars: the range is inclusive on both ends and in source bar numbers; the whole score is a valid slice", () => {
    const score = tiedFour();
    const all = sliceBars(score, 0, 3);
    expect(all.ok && firstTrack(all.value).bars).toHaveLength(4);
    expect(all.ok && all.value).toEqual(score);
  });

  test("sliceBars: out-of-range or inverted bounds fail with bar-out-of-range", () => {
    const score = tiedFour();
    for (const [from, to] of [
      [-1, 2],
      [0, 4],
      [3, 1],
      [1.5, 2],
      [Number.NaN, 2],
    ] as const) {
      expect(sliceBars(score, from, to)).toMatchObject({ ok: false, reason: "bar-out-of-range" });
    }
  });

  test("sliceBars: the slice starts with the tempo and key in force at its first bar", () => {
    const key: Key = { tonic: { letter: "D", accidental: 0 }, mode: "ionian" };
    const bars = [0, 1, 2].map(() => [[beat(0, WHOLE)]]);
    const masterBars = [
      masterBar([4, 4], { key, tempoChanges: [{ tick: 0, bpm: 100 }] }),
      masterBar([4, 4], { tempoChanges: [{ tick: 960, bpm: 140 }] }),
      masterBar([4, 4]),
    ];
    const score = makeScore(bars, { masterBars });
    const fromTwo = sliceBars(score, 2, 2);
    expect(fromTwo.ok && fromTwo.value.masterBars[0]?.tempoChanges).toEqual([{ tick: 0, bpm: 140 }]);
    expect(fromTwo.ok && fromTwo.value.masterBars[0]?.key).toEqual(key);
    // Bar 1 changes tempo at beat 2 only; at its start the tempo is still 100.
    const fromOne = sliceBars(score, 1, 2);
    expect(fromOne.ok && fromOne.value.masterBars[0]?.tempoChanges).toEqual([
      { tick: 0, bpm: 100 },
      { tick: 960, bpm: 140 },
    ]);
  });

  test("sliceBars: keeps repeat info, time signatures and section names on the sliced bars", () => {
    const masterBars = [
      masterBar([4, 4]),
      masterBar([6, 8], { section: "Verse", repeat: { open: true } }),
      masterBar([6, 8], { repeat: { close: 2 } }),
    ];
    const bars = [[[beat(0, WHOLE)]], [[beat(0, 2880)]], [[beat(0, 2880)]]];
    const r = sliceBars(makeScore(bars, { masterBars }), 1, 2);
    expect(r.ok && r.value.masterBars.map((m) => [m.timeSig, m.section, m.repeat])).toEqual([
      [[6, 8], "Verse", { open: true }],
      [[6, 8], undefined, { close: 2 }],
    ]);
  });

  test("sliceBars: a random slice of a random valid score is itself valid", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 3 }), (s, a, b) => {
        const score = randomScore(s);
        const n = firstTrack(score).bars.length;
        const from = Math.min(a, b, n - 1);
        const to = Math.min(Math.max(a, b), n - 1);
        const r = sliceBars(score, from, to);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        expect(firstTrack(r.value).bars).toHaveLength(to - from + 1);
        expect(validate(r.value)).toEqual([]);
      }),
      fcParams,
    );
  });
});

describe("trackInstrument", () => {
  test("trackInstrument returns the track's tuning, capo and fret count as a copy", () => {
    const inst = instrument(3, [62, 57, 53, 48, 43, 38]);
    const track = firstTrack(makeScore([[[beat(0, WHOLE)]]], { inst }));
    const got = trackInstrument(track);
    expect(got).toEqual({ tuning: [62, 57, 53, 48, 43, 38], capo: 3, frets: 24 });
    got.tuning[0] = 0;
    expect(track.instrument.tuning[0]).toBe(62);
  });
});
