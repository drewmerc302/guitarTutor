import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import type { Key, Score } from "@gt/contracts";
import { transpose, validate } from "../src/index.js";
import {
  CANONICAL_KEYS,
  WHOLE,
  Q,
  beat,
  beatAt,
  firstTrack,
  instrument,
  makeScore,
  masterBar,
  note,
  randomScore,
} from "./helpers.js";

const std = instrument();
const seed = fc.integer({ min: 0, max: 2 ** 31 - 1 });
const semis = fc.integer({ min: -5, max: 5 });

function ok(score: Score, n: number, refret: "same-shape" | "same-position"): Score {
  const r = transpose(score, n, { refret });
  if (!r.ok) throw new Error(`transpose failed: ${r.reason}`);
  return r.value;
}

function firstNote(score: Score, bar = 0, index = 0, n = 0) {
  const nn = beatAt(score, bar, 0, index).notes[n];
  if (!nn) throw new Error("no note");
  return nn;
}

describe("transpose", () => {
  test("SC-5 transpose(+2) then transpose(-2) is the identity (property)", () => {
    fc.assert(
      fc.property(seed, semis, (s, n) => {
        const original = randomScore(s);
        const up = transpose(original, n, { refret: "same-shape" });
        expect(up.ok).toBe(true);
        if (!up.ok) return;
        const back = transpose(up.value, -n, { refret: "same-shape" });
        expect(back.ok).toBe(true);
        if (!back.ok) return;
        expect(back.value).toEqual(randomScore(s));
        const hasNotes = firstTrack(original).bars.some((b) => b.voices.some((v) => v.some((bt) => bt.notes.length > 0)));
        if (n !== 0 && hasNotes) expect(up.value).not.toEqual(original);
      }),
      fcParams,
    );
  });

  test("same-position round trip (+n then -n, both succeeding) restores every pitch and rhythm (property)", () => {
    const flat = (s: Score) =>
      firstTrack(s).bars.map((bar) => bar.voices.map((v) => v.map((bt) => [bt.tick, bt.duration, bt.notes.map((n) => n.midi).sort((a, b) => a - b)])));
    fc.assert(
      fc.property(seed, semis, (s, n) => {
        const original = randomScore(s);
        const up = transpose(original, n, { refret: "same-position" });
        if (!up.ok) return;
        const back = transpose(up.value, -n, { refret: "same-position" });
        if (!back.ok) return;
        expect(flat(back.value)).toEqual(flat(original));
      }),
      fcParams,
    );
  });

  test("SC-5 the concrete case: +2 moves every fret and pitch by 2, -2 restores them", () => {
    const score = makeScore([[[beat(0, Q, [note(std, 3, 5), note(std, 2, 7)]), beat(Q, 3 * Q, [note(std, 6, 0)])]]]);
    const up = ok(score, 2, "same-shape");
    expect(firstNote(up, 0, 0, 0)).toMatchObject({ string: 3, fret: 7, midi: 62 });
    expect(firstNote(up, 0, 0, 1)).toMatchObject({ string: 2, fret: 9, midi: 68 });
    expect(firstNote(up, 0, 1, 0)).toMatchObject({ string: 6, fret: 2, midi: 42 });
    expect(validate(up)).toEqual([]);
    expect(ok(up, -2, "same-shape")).toEqual(score);
  });

  test("SC-6 transpose(+12, same-shape) on a piece using fret 14 fails with a typed reason", () => {
    const score = makeScore([[[beat(0, WHOLE, [note(std, 4, 14)])]]]);
    const r = transpose(score, 12, { refret: "same-shape" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("fret-out-of-range");
  });

  test("SC-6 fret 24 is allowed, 25 is not; fret 0 cannot go down", () => {
    const score = makeScore([[[beat(0, WHOLE, [note(std, 4, 14)])]]]);
    expect(transpose(score, 10, { refret: "same-shape" }).ok).toBe(true);
    expect(transpose(score, 11, { refret: "same-shape" })).toMatchObject({ ok: false, reason: "fret-out-of-range" });
    const open = makeScore([[[beat(0, WHOLE, [note(std, 1, 0)])]]]);
    expect(transpose(open, -1, { refret: "same-shape" })).toMatchObject({ ok: false, reason: "fret-out-of-range" });
  });

  test("transpose: a non-finite interval fails instead of producing garbage", () => {
    const score = makeScore([[[beat(0, WHOLE, [note(std, 4, 3)])]]]);
    expect(transpose(score, Number.NaN, { refret: "same-shape" }).ok).toBe(false);
    expect(transpose(score, Number.POSITIVE_INFINITY, { refret: "same-position" }).ok).toBe(false);
  });

  test("transpose: percussion tracks are left alone", () => {
    const drums = makeScore([[[beat(0, WHOLE, [note(std, 4, 3)])]]], { isPercussion: true });
    expect(ok(drums, 12, "same-shape")).toEqual(drums);
    expect(ok(drums, 12, "same-position")).toEqual(drums);
  });

  test("transpose: keys and chord symbols follow the music, spelled by key signature", () => {
    const cMajor: Key = { tonic: { letter: "C", accidental: 0 }, mode: "ionian" };
    const score = makeScore(
      [
        [[beat(0, WHOLE, [note(std, 3, 5)], { chord: { root: { letter: "C", accidental: 0 }, quality: "maj" } })]],
        [
          [
            beat(0, WHOLE, [note(std, 3, 7)], {
              chord: { root: { letter: "G", accidental: 0 }, quality: "maj", bass: { letter: "B", accidental: 0 } },
            }),
          ],
        ],
      ],
      { masterBars: [masterBar([4, 4], { key: cMajor }), masterBar()] },
    );
    const up = ok(score, 3, "same-shape");
    expect(up.masterBars[0]?.key).toEqual({ tonic: { letter: "E", accidental: -1 }, mode: "ionian" });
    expect(beatAt(up, 0, 0, 0).chord).toEqual({ root: { letter: "E", accidental: -1 }, quality: "maj" });
    expect(beatAt(up, 1, 0, 0).chord).toEqual({
      root: { letter: "B", accidental: -1 },
      quality: "maj",
      bass: { letter: "D", accidental: 0 },
    });
    expect(ok(up, -3, "same-shape")).toEqual(score);
    const aMinor: Key = { tonic: { letter: "A", accidental: 0 }, mode: "aeolian" };
    const minor = makeScore([[[beat(0, WHOLE)]]], { masterBars: [masterBar([4, 4], { key: aMinor })] });
    expect(ok(minor, 1, "same-shape").masterBars[0]?.key).toEqual({
      tonic: { letter: "B", accidental: -1 },
      mode: "aeolian",
    });
  });

  test("SC-5 canonical keys survive a round trip through any interval", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: CANONICAL_KEYS.length - 1 }), fc.integer({ min: -11, max: 11 }), (k, n) => {
        const key = CANONICAL_KEYS[k] as Key;
        const score = makeScore([[[beat(0, WHOLE)]]], { masterBars: [masterBar([4, 4], { key })] });
        const there = ok(score, n, "same-shape");
        expect(ok(there, -n, "same-shape")).toEqual(score);
      }),
      fcParams,
    );
  });

  describe("same-position", () => {
    test("a note an octave up is reassigned to the string that keeps the hand where it was", () => {
      // String 6 fret 5 is A2 (45). An octave up is A3 (57): string 5 fret 12, string 4 fret 7,
      // string 3 fret 2. Only string 4 fret 7 stays near fret 5.
      const score = makeScore([[[beat(0, WHOLE, [note(std, 6, 5)])]]]);
      const up = ok(score, 12, "same-position");
      expect(firstNote(up)).toMatchObject({ string: 4, fret: 7, midi: 57 });
      expect(validate(up)).toEqual([]);
    });

    test("notes of one chord land on distinct strings, each near the original hand position", () => {
      // String 5 fret 3 (48) and string 4 fret 5 (55) up an octave: 60 and 67.
      // 60 fits near fret 3 to 6 only on string 3 fret 5, 67 only on string 1 fret 3.
      const score = makeScore([[[beat(0, WHOLE, [note(std, 5, 3), note(std, 4, 5)])]]]);
      const up = ok(score, 12, "same-position");
      const got = beatAt(up, 0, 0, 0)
        .notes.map((n) => [n.string, n.fret, n.midi])
        .sort();
      expect(got).toEqual([
        [1, 3, 67],
        [3, 5, 60],
      ]);
      expect(validate(up)).toEqual([]);
    });

    test("a tie keeps the same string and fret as its origin, and the reference follows", () => {
      const origin = note(std, 6, 5);
      const dest = note(std, 6, 5, { tieFrom: { bar: 0, voice: 0, beat: 0, string: 6 } });
      const score = makeScore([[[beat(0, WHOLE, [origin])]], [[beat(0, WHOLE, [dest])]]]);
      const up = ok(score, 12, "same-position");
      expect(firstNote(up, 1)).toMatchObject({ string: 4, fret: 7, tieFrom: { bar: 0, voice: 0, beat: 0, string: 4 } });
      expect(validate(up)).toEqual([]);
    });

    test("hammer-on and pull-off partners stay on one string", () => {
      const score = makeScore([
        [[beat(0, 2 * Q, [note(std, 3, 5, { link: "hammer" })]), beat(2 * Q, 2 * Q, [note(std, 3, 6)])]],
      ]);
      const up = ok(score, 5, "same-position");
      expect(firstNote(up, 0, 0)).toMatchObject({ string: 2, fret: 6, link: "hammer" });
      expect(firstNote(up, 0, 1)).toMatchObject({ string: 2, fret: 7 });
    });

    test("when linked notes cannot share a string inside the hand position, it fails", () => {
      // Free assignment would put the first note on string 1 (open) and the second on string 2;
      // linked, they must share a string, and no string holds both near fret 6 to 9.
      const score = makeScore([
        [[beat(0, 2 * Q, [note(std, 3, 6, { link: "pull" })]), beat(2 * Q, 2 * Q, [note(std, 3, 7)])]],
      ]);
      const r = transpose(score, 3, { refret: "same-position" });
      expect(r).toMatchObject({ ok: false, reason: "no-string-assignment" });
    });

    test("notes of different voices sounding together never end on one string", () => {
      let checked = 0;
      for (let s1 = 1; s1 <= 6; s1++) {
        for (let s2 = 1; s2 <= 6; s2++) {
          if (s1 === s2) continue;
          for (const f1 of [0, 3, 5, 7]) {
            for (const f2 of [0, 2, 5, 8]) {
              for (const n of [-5, -2, 2, 5, 7]) {
                const score = makeScore([[[beat(0, WHOLE, [note(std, s1, f1)])], [beat(0, WHOLE, [note(std, s2, f2)])]]]);
                const r = transpose(score, n, { refret: "same-position" });
                if (!r.ok) continue;
                const a = beatAt(r.value, 0, 0, 0).notes[0];
                const b = beatAt(r.value, 0, 1, 0).notes[0];
                expect(a?.string).not.toBe(b?.string);
                expect(validate(r.value)).toEqual([]);
                checked++;
              }
            }
          }
        }
      }
      expect(checked).toBeGreaterThan(100);
    });

    test("voices that do not overlap in time may share a string", () => {
      // Voice 0 sounds the first half, voice 1 the second half: no conflict is created.
      const score = makeScore([
        [[beat(0, 2 * Q, [note(std, 3, 5)]), beat(2 * Q, 2 * Q)], [beat(0, 2 * Q), beat(2 * Q, 2 * Q, [note(std, 3, 5)])]],
      ]);
      const up = ok(score, 12, "same-position");
      expect(beatAt(up, 0, 0, 0).notes[0]?.string).toBe(beatAt(up, 0, 1, 1).notes[0]?.string);
    });

    test("a link ties a note only to the immediately following beat, not to a later note on its string", () => {
      // The linked note's successor is a rest and the next note on string 3 comes two beats later.
      // Previously those two were forced onto one string and no string held both; now the link is dangling.
      const score = makeScore([
        [
          [
            beat(0, Q, [note(std, 3, 6, { link: "pull" })]),
            beat(Q, Q),
            beat(2 * Q, Q, [note(std, 3, 7)]),
            beat(3 * Q, Q),
          ],
        ],
      ]);
      expect(transpose(score, 3, { refret: "same-position" }).ok).toBe(true);
    });

    test("a link to the next beat on the same string still keeps both notes on one string across a bar line", () => {
      const score = makeScore([
        [[beat(0, WHOLE, [note(std, 3, 5, { link: "hammer" })])]],
        [[beat(0, WHOLE, [note(std, 3, 6)])]],
      ]);
      const up = ok(score, 5, "same-position");
      expect(firstNote(up, 0, 0).string).toBe(firstNote(up, 1, 0).string);
    });

    test("a pitch that is not on the neck fails with no-string-assignment", () => {
      const score = makeScore([[[beat(0, WHOLE, [note(std, 1, 14)])]]]);
      expect(transpose(score, 12, { refret: "same-position" })).toMatchObject({
        ok: false,
        reason: "no-string-assignment",
      });
    });

    test("transpose(0) is the identity (property)", () => {
      fc.assert(
        fc.property(seed, (s) => {
          expect(ok(randomScore(s), 0, "same-position")).toEqual(randomScore(s));
        }),
        fcParams,
      );
    });

    test("whenever it succeeds the result is valid, moved by exactly the interval, and the rhythm is unchanged", () => {
      fc.assert(
        fc.property(seed, fc.integer({ min: -12, max: 12 }), (s, n) => {
          const original = randomScore(s);
          const r = transpose(original, n, { refret: "same-position" });
          if (!r.ok) {
            expect(r.reason).toBe("no-string-assignment");
            return;
          }
          expect(validate(r.value).filter((i) => i.severity === "error")).toEqual([]);
          const before = firstTrack(original).bars.flatMap((b) => b.voices.flat());
          const after = firstTrack(r.value).bars.flatMap((b) => b.voices.flat());
          expect(after.map((b) => [b.tick, b.duration])).toEqual(before.map((b) => [b.tick, b.duration]));
          before.forEach((b, i) => {
            const midis = b.notes.map((x) => x.midi + n).sort();
            expect((after[i]?.notes ?? []).map((x) => x.midi).sort()).toEqual(midis);
          });
        }),
        fcParams,
      );
    });
  });
});
