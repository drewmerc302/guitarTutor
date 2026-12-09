import { describe, expect, test } from "vitest";
import type { MasterBar, RepeatInfo, Score } from "@gt/contracts";
import { unroll } from "../src/index.js";
import { WHOLE, emptyScore, masterBar, order } from "./helpers.js";

/** Builds a 4/4 score whose master bars carry the given repeat info (undefined = none). */
function withRepeats(repeats: (RepeatInfo | undefined)[]): Score {
  const masterBars: MasterBar[] = repeats.map((r) => masterBar([4, 4], r ? { repeat: r } : {}));
  return emptyScore(repeats.length, masterBars);
}

function run(score: Score): number[] {
  const r = unroll(score);
  if (!r.ok) throw new Error(`unroll failed: ${r.reason}`);
  return order(r.value.bars);
}

describe("unroll structure checks", () => {
  test("an open while a repeat is still open replaces the earlier open", () => {
    expect(run(withRepeats([{ open: true }, { open: true }, { close: 2 }, { close: 2 }]))).toEqual([0, 1, 2, 1, 2, 3, 3]);
    // Real-file shape: a stray open earlier in the piece, then the real section with its close.
    expect(run(withRepeats([{ open: true }, undefined, { open: true }, undefined, { close: 2 }, undefined]))).toEqual([
      0, 1, 2, 3, 4, 2, 3, 4, 5,
    ]);
    // Real-file shape: a stray open that is never closed just plays through once.
    expect(run(withRepeats([{ open: true }, undefined, undefined, { open: true }, undefined]))).toEqual([0, 1, 2, 3, 4]);
  });

  test("two sequential repeats are not nested", () => {
    expect(run(withRepeats([{ open: true }, { close: 2 }, { open: true }, { close: 2 }]))).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
  });

  test("an ending number above the repeat count raises the number of passes to the highest ending", () => {
    const run2 = (repeats: (RepeatInfo | undefined)[]) => {
      const r = unroll(withRepeats(repeats));
      if (!r.ok) throw new Error(`unroll failed: ${r.reason}`);
      return { order: order(r.value.bars), pass: r.value.bars.map((b) => b.pass) };
    };
    expect(run2([{ open: true }, { close: 2, endings: [1, 2] }, { endings: [3] }, undefined])).toEqual({
      order: [0, 1, 0, 1, 0, 2, 3],
      pass: [1, 1, 2, 2, 3, 3, 1],
    });
    expect(run2([{ close: 2, endings: [1, 2, 3, 4] }])).toEqual({ order: [0, 0, 0, 0], pass: [1, 2, 3, 4] });
    expect(run2([{ open: true }, { close: 3, endings: [1, 2, 3] }, { endings: [4] }])).toEqual({
      order: [0, 1, 0, 1, 0, 1, 0, 2],
      pass: [1, 1, 2, 2, 3, 3, 4, 4],
    });
  });

  test("an ending above the repeat count still plays only its last ending after a da capo", () => {
    const score = withRepeats([{ open: true }, { close: 2, endings: [1, 2] }, { endings: [3] }, { jump: "da-capo" }]);
    // First time: 0 1 0 1 0 2 3 (D.C.). Second time: no repeats, only the last ending: 0 2 3.
    expect(run(score)).toEqual([0, 1, 0, 1, 0, 2, 3, 0, 2, 3]);
  });

  test("zero, negative or fractional time signatures fail instead of producing NaN ticks", () => {
    for (const sig of [[4, 0], [0, 4], [-4, 4], [2.5, 4]] as [number, number][]) {
      const score = emptyScore(1, [masterBar(sig)]);
      expect(unroll(score)).toMatchObject({ ok: false, reason: "invalid-repeat-structure" });
    }
  });
});

describe("unroll", () => {
  // Layout, the one of fixtures/repeat-endings: 5 source bars.
  //   bar 0 repeat open | bar 1 | bar 2 ending 1 | bar 3 ending 1 + repeat close (2 plays) | bar 4 ending 2
  // The repeated section is the 4 bars 0 to 3 (ending 1 is two bars long). Pass 1 plays
  // 0 1 2 3 and jumps back at the close; pass 2 plays 0 1, skips the ending 1 bars and
  // plays bar 4: 0 1 2 3 0 1 4, seven bars.
  const fixtureLayout = (): Score =>
    withRepeats([{ open: true }, undefined, { endings: [1] }, { endings: [1], close: 2 }, { endings: [2] }]);

  test("SC-4 a 4-bar repeat with first and second endings unrolls to 7 bars in the right order", () => {
    const r = unroll(fixtureLayout());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.bars).toHaveLength(7);
    expect(order(r.value.bars)).toEqual([0, 1, 2, 3, 0, 1, 4]);
    expect(r.value.bars.map((b) => b.pass)).toEqual([1, 1, 1, 1, 2, 2, 2]);
    expect(r.value.bars.map((b) => b.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(r.value.bars.map((b) => b.startTick)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => i * WHOLE));
    expect(r.value.bars.map((b) => b.endTick)).toEqual([1, 2, 3, 4, 5, 6, 7].map((i) => i * WHOLE));
    expect(r.value.endTick).toBe(7 * WHOLE);
    expect(r.value.sourceToUnrolled).toEqual([[0, 4], [1, 5], [2], [3], [6]]);
  });

  test("SC-4 the other common layout, one-bar endings after a 3-bar body, is 0 1 2 3 0 1 2 4", () => {
    const score = withRepeats([{ open: true }, undefined, undefined, { endings: [1], close: 2 }, { endings: [2] }]);
    expect(run(score)).toEqual([0, 1, 2, 3, 0, 1, 2, 4]);
  });

  test("unroll: a score without repeats plays once in order, and uses each bar's own length", () => {
    const masterBars = [masterBar([4, 4]), masterBar([6, 8]), masterBar([3, 4])];
    const r = unroll(emptyScore(3, masterBars));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(order(r.value.bars)).toEqual([0, 1, 2]);
    expect(r.value.bars.map((b) => b.startTick)).toEqual([0, 3840, 3840 + 2880]);
    expect(r.value.endTick).toBe(3840 + 2880 + 2880);
    expect(r.value.sourceToUnrolled).toEqual([[0], [1], [2]]);
  });

  test("unroll: an empty score unrolls to nothing", () => {
    const r = unroll({ title: "", tracks: [], masterBars: [], source: { kind: "generated", generator: "events" } });
    expect(r).toEqual({ ok: true, value: { bars: [], sourceToUnrolled: [], endTick: 0 } });
  });

  test("unroll: a close count is the total number of plays", () => {
    expect(run(withRepeats([{ open: true }, { close: 3 }, undefined]))).toEqual([0, 1, 0, 1, 0, 1, 2]);
    expect(run(withRepeats([{ open: true }, { close: 2 }]))).toEqual([0, 1, 0, 1]);
    expect(run(withRepeats([{ open: true }, { close: 1 }]))).toEqual([0, 1]);
  });

  test("unroll: a close without an open repeats from the start, and the next repeat starts after the previous one", () => {
    expect(run(withRepeats([undefined, { close: 2 }, undefined]))).toEqual([0, 1, 0, 1, 2]);
    expect(run(withRepeats([{ open: true }, { close: 2 }, undefined, { close: 2 }]))).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
  });

  test("unroll: an ending can belong to several passes", () => {
    // 3 plays: ending [1, 2] on passes 1 and 2, ending [3] on pass 3.
    const score = withRepeats([{ open: true }, { endings: [1, 2], close: 3 }, { endings: [3] }]);
    expect(run(score)).toEqual([0, 1, 0, 1, 0, 2]);
  });

  test("unroll: da capo plays from the top once", () => {
    expect(run(withRepeats([undefined, undefined, { jump: "da-capo" }]))).toEqual([0, 1, 2, 0, 1, 2]);
    expect(run(withRepeats([undefined, { jump: "da-capo" }, undefined]))).toEqual([0, 1, 0, 1, 2]);
  });

  test("unroll: da capo al fine stops on the bar marked fine, and fine is ignored on the first pass", () => {
    const score = withRepeats([undefined, { marker: "fine" }, undefined, { jump: "da-capo-al-fine" }]);
    expect(run(score)).toEqual([0, 1, 2, 3, 0, 1]);
  });

  test("unroll: dal segno jumps to the segno bar", () => {
    const score = withRepeats([undefined, { marker: "segno" }, undefined, { jump: "dal-segno" }, undefined]);
    expect(run(score)).toEqual([0, 1, 2, 3, 1, 2, 3, 4]);
  });

  test("unroll: dal segno al coda jumps at the to-coda bar to the coda bar", () => {
    const score = withRepeats([
      undefined,
      { marker: "segno" },
      { jump: "to-coda" },
      { jump: "dal-segno-al-coda" },
      { marker: "coda" },
    ]);
    // First pass ignores "to coda"; after the D.S. the to-coda bar sends playback to the coda.
    expect(run(score)).toEqual([0, 1, 2, 3, 1, 2, 4]);
  });

  test("unroll: dal segno al fine, segno-segno and double coda variants", () => {
    const alFine = withRepeats([undefined, { marker: "segno" }, { marker: "fine" }, { jump: "dal-segno-al-fine" }]);
    expect(run(alFine)).toEqual([0, 1, 2, 3, 1, 2]);
    const ss = withRepeats([
      { marker: "segno" },
      { marker: "segno-segno" },
      undefined,
      { jump: "dal-segno-segno" },
    ]);
    expect(run(ss)).toEqual([0, 1, 2, 3, 1, 2, 3]);
    const dbl = withRepeats([
      undefined,
      { jump: "to-double-coda" },
      { jump: "da-capo-al-double-coda" },
      { marker: "double-coda" },
    ]);
    expect(run(dbl)).toEqual([0, 1, 2, 0, 1, 3]);
    const dcCoda = withRepeats([undefined, { jump: "to-coda" }, { jump: "da-capo-al-coda" }, { marker: "coda" }]);
    expect(run(dcCoda)).toEqual([0, 1, 2, 0, 1, 3]);
  });

  test("unroll: repeats are not taken again after a da capo, and the last ending is played", () => {
    const score = withRepeats([
      { open: true },
      { close: 2 },
      { jump: "da-capo" },
    ]);
    expect(run(score)).toEqual([0, 1, 0, 1, 2, 0, 1, 2]);
    const endings = withRepeats([
      { open: true },
      { endings: [1], close: 2 },
      { endings: [2] },
      { jump: "da-capo" },
    ]);
    // First time through: 0 1 0 2 3 (D.C.). Second time through: no repeat, ending 2 only: 0 2 3.
    expect(run(endings)).toEqual([0, 1, 0, 2, 3, 0, 2, 3]);
  });

  test("unroll: a jump with no target fails with invalid-repeat-structure", () => {
    for (const jump of ["dal-segno", "dal-segno-al-fine", "dal-segno-segno"] as const) {
      const r = unroll(withRepeats([undefined, { jump }]));
      expect(r).toMatchObject({ ok: false, reason: "invalid-repeat-structure" });
    }
    const noCoda = withRepeats([undefined, { jump: "to-coda" }, { jump: "da-capo-al-coda" }]);
    expect(unroll(noCoda)).toMatchObject({ ok: false, reason: "invalid-repeat-structure" });
  });

  test("unroll: nonsense repeat counts or endings fail with invalid-repeat-structure", () => {
    expect(unroll(withRepeats([{ open: true }, { close: 0 }]))).toMatchObject({
      ok: false,
      reason: "invalid-repeat-structure",
    });
    expect(unroll(withRepeats([{ open: true }, { close: 2.5 }]))).toMatchObject({
      ok: false,
      reason: "invalid-repeat-structure",
    });
    expect(unroll(withRepeats([{ endings: [0] }]))).toMatchObject({ ok: false, reason: "invalid-repeat-structure" });
  });

  test("unroll: a huge repeat count is stopped by the length guard", () => {
    const r = unroll(withRepeats([{ open: true }, { close: 1_000_000 }]));
    expect(r).toMatchObject({ ok: false, reason: "unroll-too-long" });
  });

  test("unroll: jumps cannot loop forever (each jump is taken once)", () => {
    // Segno and the jump on the same bar; to-coda target before its bar.
    expect(run(withRepeats([{ marker: "segno", jump: "dal-segno" }]))).toEqual([0, 0]);
    const loopy = withRepeats([{ marker: "coda" }, { jump: "to-coda" }, { jump: "da-capo-al-coda" }]);
    const r = unroll(loopy);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.bars.length).toBeLessThan(20);
  });
});
