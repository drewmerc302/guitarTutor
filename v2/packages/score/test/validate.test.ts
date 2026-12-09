import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import type { Beat, Score } from "@gt/contracts";
import { validate } from "../src/index.js";
import { E8, Q, WHOLE, beat, firstTrack, instrument, makeScore, masterBar, note, randomScore } from "./helpers.js";

const std = instrument();

function oneBar(beats: Beat[], inst = std): Score {
  return makeScore([[beats]], { inst });
}

describe("validate", () => {
  test("SC-1 a note whose pitch disagrees with tuning plus capo plus fret is reported", () => {
    // String 1 fret 3 is MIDI 67; the note claims 68.
    const bad = note(std, 1, 3, { midi: 68 });
    const score = oneBar([beat(0, Q, [bad]), beat(Q, 3 * Q)]);
    const issues = validate(score);
    const mismatches = issues.filter((i) => i.code === "pitch-mismatch");
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]?.severity).toBe("error");
    expect(mismatches[0]?.where).toEqual({ track: "t1", bar: 0, voice: 0, beat: 0, string: 1 });
    expect(issues).toHaveLength(1);
  });

  test("SC-1 the capo counts: a note computed without the capo is reported, one with it is not", () => {
    const capo2 = instrument(2);
    const right = note(capo2, 3, 5); // 55 + 2 + 5 = 62
    const wrong = note(capo2, 3, 5, { midi: 60 });
    expect(right.midi).toBe(62);
    expect(validate(oneBar([beat(0, WHOLE, [right])], capo2))).toEqual([]);
    const issues = validate(oneBar([beat(0, WHOLE, [wrong])], capo2));
    expect(issues.map((i) => i.code)).toEqual(["pitch-mismatch"]);
  });

  test("SC-1 a note on a string the instrument does not have, or an impossible fret, is reported", () => {
    const badString = note(std, 1, 0, { string: 7, midi: 60 });
    const badFret = note(std, 2, 3, { fret: 25 });
    const nonInteger = note(std, 3, 0, { fret: 1.5, midi: 56 });
    const issues = validate(
      oneBar([beat(0, Q, [badString]), beat(Q, Q, [badFret]), beat(2 * Q, Q, [nonInteger]), beat(3 * Q, Q)]),
    );
    expect(issues.map((i) => i.code).sort()).toEqual(["fret-out-of-range", "fret-out-of-range", "string-out-of-range"]);
    expect(issues.every((i) => i.severity === "error")).toBe(true);
  });

  test("SC-2 two overlapping notes on one string in one voice are reported", () => {
    // Beat 1 starts at 960 while beat 0 still rings until 1920; both on string 3.
    const a = note(std, 3, 2);
    const b = note(std, 3, 4);
    const score = oneBar([beat(0, 2 * Q, [a]), beat(Q, 2 * Q, [b])]);
    const issues = validate(score).filter((i) => i.code === "overlapping-notes");
    expect(issues).toHaveLength(1);
    expect(issues[0]?.severity).toBe("error");
    expect(issues[0]?.where).toMatchObject({ track: "t1", bar: 0, voice: 0, string: 3 });
  });

  test("SC-2 two notes on one string inside one beat overlap", () => {
    const score = oneBar([beat(0, WHOLE, [note(std, 2, 1), note(std, 2, 3)])]);
    expect(validate(score).filter((i) => i.code === "overlapping-notes")).toHaveLength(1);
  });

  test("SC-2 different strings, back-to-back notes and notes in different voices are not overlaps", () => {
    const back = oneBar([beat(0, 2 * Q, [note(std, 3, 2)]), beat(2 * Q, 2 * Q, [note(std, 3, 4)])]);
    expect(validate(back)).toEqual([]);
    const chord = oneBar([beat(0, WHOLE, [note(std, 3, 2), note(std, 4, 2)])]);
    expect(validate(chord)).toEqual([]);
    const twoVoices = makeScore([[[beat(0, WHOLE, [note(std, 3, 2)])], [beat(0, WHOLE, [note(std, 3, 4)])]]]);
    expect(validate(twoVoices)).toEqual([]);
  });

  test("SC-2 grace beats do not count as overlapping the beat they ornament", () => {
    const score = oneBar([
      beat(0, 0, [note(std, 3, 2)], { grace: "before" }),
      beat(0, WHOLE, [note(std, 3, 4)]),
    ]);
    expect(validate(score)).toEqual([]);
  });

  test("SC-3 a bar whose beats do not fill the time signature is reported, with the bar number", () => {
    const full = [beat(0, WHOLE)];
    const short = [beat(0, Q), beat(Q, Q), beat(2 * Q, Q)]; // 2880 of 3840
    const score = makeScore([[full], [full], [short]]);
    const issues = validate(score);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.code).toBe("bar-underfilled");
    expect(issues[0]?.where.bar).toBe(2);
    expect(issues[0]?.where.track).toBe("t1");
    expect(issues[0]?.message).toContain("3"); // display number, 1-based
  });

  test("SC-3 an overfilled bar is reported as an error", () => {
    const over = [beat(0, Q), beat(Q, Q), beat(2 * Q, Q), beat(3 * Q, Q), beat(4 * Q, Q)];
    const issues = validate(makeScore([[over]]));
    expect(issues.map((i) => i.code)).toEqual(["bar-overfilled"]);
    expect(issues[0]?.severity).toBe("error");
    expect(issues[0]?.where.bar).toBe(0);
  });

  test("SC-3 the time signature sets the bar length (6/8 is 2880 ticks)", () => {
    const sixEight = makeScore([[[beat(0, 3 * E8), beat(3 * E8, 3 * E8)]]], { masterBars: [masterBar([6, 8])] });
    expect(validate(sixEight)).toEqual([]);
    const wrong = makeScore([[[beat(0, WHOLE)]]], { masterBars: [masterBar([6, 8])] });
    expect(validate(wrong).map((i) => i.code)).toEqual(["bar-overfilled"]);
  });

  test("SC-3 an empty second voice is ignored; a bar with no beats at all is underfilled", () => {
    const twoVoices = makeScore([[[beat(0, WHOLE)], []]]);
    expect(validate(twoVoices)).toEqual([]);
    const empty = makeScore([[[]]]);
    const issues = validate(empty);
    expect(issues.map((i) => i.code)).toEqual(["bar-underfilled"]);
  });

  test("SC-3 grace beats are not counted towards the bar", () => {
    const score = oneBar([beat(0, 240, [note(std, 1, 0)], { grace: "before" }), beat(0, WHOLE, [note(std, 1, 1)])]);
    expect(validate(score)).toEqual([]);
  });

  test("validate: a tie whose origin is the same string and fret is accepted", () => {
    const origin = note(std, 2, 5);
    const dest = note(std, 2, 5, { tieFrom: { bar: 0, voice: 0, beat: 0, string: 2 } });
    const score = makeScore([[[beat(0, WHOLE, [origin])]], [[beat(0, WHOLE, [dest])]]]);
    expect(validate(score)).toEqual([]);
  });

  test("validate: a tie whose origin has another fret, another string or does not exist is reported", () => {
    const origin = note(std, 2, 5);
    const wrongFret = note(std, 2, 7, { tieFrom: { bar: 0, voice: 0, beat: 0, string: 2 } });
    const wrongString = note(std, 3, 5, { tieFrom: { bar: 0, voice: 0, beat: 0, string: 2 } });
    const dangling = note(std, 2, 5, { tieFrom: { bar: 0, voice: 0, beat: 9, string: 2 } });
    const noNote = note(std, 2, 5, { tieFrom: { bar: 0, voice: 0, beat: 0, string: 4 } });
    for (const dest of [wrongFret, wrongString, dangling, noNote]) {
      const score = makeScore([[[beat(0, WHOLE, [origin])]], [[beat(0, WHOLE, [dest])]]]);
      const issues = validate(score);
      expect(issues.map((i) => i.code)).toEqual(["tie-mismatch"]);
      expect(issues[0]?.where).toMatchObject({ track: "t1", bar: 1, voice: 0, beat: 0 });
    }
  });

  test("validate: a tie that points forward in time is reported", () => {
    const a = note(std, 2, 5, { tieFrom: { bar: 1, voice: 0, beat: 0, string: 2 } });
    const b = note(std, 2, 5);
    const score = makeScore([[[beat(0, WHOLE, [a])]], [[beat(0, WHOLE, [b])]]]);
    expect(validate(score).map((i) => i.code)).toEqual(["tie-mismatch"]);
  });

  test("validate: issues are located by track id when there are several tracks", () => {
    const score = oneBar([beat(0, WHOLE, [note(std, 1, 3, { midi: 1 })])]);
    const second = structuredClone(firstTrack(score));
    second.id = "t2";
    second.bars = [{ voices: [[beat(0, Q)]] }];
    score.tracks.push(second);
    const issues = validate(score);
    expect(issues.map((i) => [i.where.track, i.code]).sort()).toEqual([
      ["t1", "pitch-mismatch"],
      ["t2", "bar-underfilled"],
    ]);
  });

  test("validate: a valid random score has no issues at all", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
        expect(validate(randomScore(seed))).toEqual([]);
      }),
      fcParams,
    );
  });
});
