import { describe, expect, test } from "vitest";
import type { Beat, ChordSymbol, FretEvent, Instrument, Score, Timeline } from "@gt/contracts";
import { compile } from "../../src/compile/index.js";
import { E8, Q, STANDARD, beat, compileOk, handScore, note } from "./helpers.js";

const BAR = 4 * Q;
const C: ChordSymbol = { root: { letter: "C", accidental: 0 }, quality: "maj" };
const G: ChordSymbol = { root: { letter: "G", accidental: 0 }, quality: "maj" };
const AM: ChordSymbol = { root: { letter: "A", accidental: 0 }, quality: "m" };
const EM: ChordSymbol = { root: { letter: "E", accidental: 0 }, quality: "m" };
const F: ChordSymbol = { root: { letter: "F", accidental: 0 }, quality: "maj" };

function tl(bars: Beat[][][], master: Parameters<typeof handScore>[1] = [], inst?: Instrument): Timeline {
  return compileOk(handScore(bars, master, inst), "t");
}

function byId(t: Timeline, id: string): FretEvent {
  const e = t.events.find((x) => x.id === id);
  if (e === undefined) throw new Error(`no event ${id}; have ${t.events.map((x) => x.id).join(", ")}`);
  return e;
}

describe("compile: chord spans", () => {
  test("spans run from each beat chord symbol to the next or the end; same-tick duplicates keep the first; graces are ignored", () => {
    const t = tl([
      [
        [
          beat(0, Q, [note(5, 3)], { chord: C }),
          beat(Q, Q, [note(5, 3)]),
          beat(2 * Q, 0, [note(4, 2)], { grace: "before", chord: F }),
          beat(2 * Q, 2 * Q, [note(4, 2)]),
        ],
        [beat(0, BAR, [note(1, 0)], { chord: AM })],
      ],
      [[beat(0, BAR, [note(6, 3)], { chord: G })], [beat(0, 2 * Q, []), beat(2 * Q, 2 * Q, [], { chord: EM })]],
    ]);
    expect(t.chords).toEqual([
      { startTick: 0, endTick: BAR, chord: C, source: "file" },
      { startTick: BAR, endTick: BAR + 2 * Q, chord: G, source: "file" },
      { startTick: BAR + 2 * Q, endTick: 2 * BAR, chord: EM, source: "file" },
    ]);
  });

  test("no chord symbols means no chord spans", () => {
    expect(tl([[[beat(0, BAR, [note(3, 5)])]]]).chords).toEqual([]);
  });

  test("own __proto__ keys in chord symbols and keys are not copied (prototype unchanged)", () => {
    const chord = JSON.parse(
      '{"root":{"letter":"C","accidental":0,"__proto__":{"polluted":true}},"quality":"maj","__proto__":{"polluted":true}}',
    ) as ChordSymbol;
    const key = JSON.parse(
      '{"tonic":{"letter":"A","accidental":0},"mode":"aeolian","__proto__":{"polluted":true}}',
    ) as Score["masterBars"][0]["key"];
    const t = tl([[[beat(0, BAR, [note(3, 5)], { chord })]]], [{ key }]);
    for (const out of [t.chords[0]?.chord, t.chords[0]?.chord.root, t.key]) {
      expect(Object.getPrototypeOf(out)).toBe(Object.prototype);
      expect(Object.prototype.hasOwnProperty.call(out, "__proto__")).toBe(false);
      expect("polluted" in (out as object)).toBe(false);
    }
    expect(t.chords[0]?.chord).toEqual({ root: { letter: "C", accidental: 0 }, quality: "maj" });
    expect(t.key).toEqual({ tonic: { letter: "A", accidental: 0 }, mode: "aeolian" });
  });
});

describe("compile: options and failures", () => {
  test("opts.confidence is carried into the timeline; the default is all 1", () => {
    const score = handScore([[[beat(0, BAR, [note(3, 5)])]]]);
    const conf = { sequence: 0.5, timing: 0.25, articulation: 0.75 };
    const result = compile(score, "t", { confidence: conf });
    expect(result.ok && result.value.confidence).toEqual(conf);
    expect(result.ok && result.value.confidence).not.toBe(conf);
    expect(compileOk(score, "t").confidence).toEqual({ sequence: 1, timing: 1, articulation: 1 });
  });

  test("a percussion track and an unrollable score fail with typed reasons", () => {
    const drums = handScore([[[beat(0, BAR, [])]]]);
    (drums.tracks[0] as Score["tracks"][0]).isPercussion = true;
    expect(compile(drums, "t")).toMatchObject({ ok: false, reason: "percussion-track" });
    const broken = handScore([[[beat(0, BAR, [])]]], [{ timeSig: [0, 4] }]);
    expect(compile(broken, "t")).toMatchObject({ ok: false, reason: "invalid-repeat-structure" });
  });

  test("a track with fewer bars than the master bars compiles the bars it has", () => {
    const score = handScore([[[beat(0, BAR, [note(3, 5)])]], [[beat(0, BAR, [note(3, 7)])]]]);
    (score.tracks[0] as Score["tracks"][0]).bars.length = 1;
    const t = compileOk(score, "t");
    expect(t.endTick).toBe(2 * BAR);
    expect(t.events.map((e) => e.id)).toEqual(["0/3"]);
  });
});

describe("compile: graces, ties and voices", () => {
  test("an on-the-beat grace starts on the beat and shifts its main note later (new id)", () => {
    const t = tl([
      [
        [
          beat(0, Q, [note(3, 5)]),
          beat(Q, 0, [note(3, 7)], { grace: "on" }),
          beat(Q, Q, [note(3, 9)]),
          beat(2 * Q, 2 * Q, []),
        ],
      ],
    ]);
    expect(t.events.map((e) => [e.id, e.fret, e.duration])).toEqual([
      ["0/3", 5, 960],
      ["960/3", 7, 30],
      ["990/3", 9, 930],
    ]);
  });

  test("graces with no room are dropped: before the beat at tick 0, on the beat of a 1-tick note", () => {
    const t = tl([
      [
        [
          beat(0, 0, [note(3, 7)], { grace: "before" }),
          beat(0, Q, [note(3, 9)]),
          beat(Q, 0, [note(3, 2)], { grace: "on" }),
          beat(Q, 1, [note(3, 4)]),
          beat(Q + 1, 3 * Q - 1, []),
        ],
      ],
    ]);
    expect(t.events.map((e) => [e.id, e.fret])).toEqual([
      ["0/3", 9],
      ["960/3", 4],
    ]);
  });

  test("a trailing before-grace with no main beat ends at its own tick and cuts the note before it", () => {
    const t = tl([[[beat(0, 2 * Q, [note(3, 5)]), beat(2 * Q, 0, [note(3, 7)], { grace: "before" })]]]);
    expect(t.events.map((e) => [e.id, e.fret, e.duration])).toEqual([
      ["0/3", 5, 1890],
      ["1890/3", 7, 30],
    ]);
  });

  test("a tie that matches no origin is its own event with via 'tie'", () => {
    const ref = { bar: 0, voice: 0, beat: 0, string: 3 };
    const t = tl([
      [
        [
          beat(0, Q, [note(3, 5)]),
          beat(Q, Q, [note(3, 7, { tieFrom: ref })]),
          beat(2 * Q, Q, []),
          beat(3 * Q, Q, [note(3, 7, { tieFrom: { ...ref, beat: 1 } })]),
        ],
      ],
    ]);
    expect(t.events.map((e) => [e.id, e.via])).toEqual([
      ["0/3", "pick"],
      ["960/3", "tie"],
      ["2880/3", "tie"],
    ]);
  });

  test("a tied continuation carries its link and vibrato onto the merged event", () => {
    const ref = { bar: 0, voice: 0, beat: 0, string: 3 };
    const t = tl([
      [
        [
          beat(0, Q, [note(3, 5)]),
          beat(Q, Q, [note(3, 5, { tieFrom: ref, vibrato: "wide", link: "hammer" })]),
          beat(2 * Q, Q, [note(3, 7)]),
          beat(3 * Q, Q, [note(3, 7, { tieFrom: { ...ref, beat: 2 }, slideOut: "down" })]),
        ],
      ],
    ]);
    const merged = byId(t, "0/3");
    expect(merged.duration).toBe(2 * Q);
    // Vibrato from the continuation's start: 960 + min(150 ms = 288, 25% of 960 = 240).
    expect(merged.vibrato).toEqual({ depth: "wide", startTick: 1200 });
    const dest = byId(t, "1920/3");
    expect(dest.via).toBe("hammer");
    expect(dest.duration).toBe(2 * Q);
    expect(dest.slide).toEqual({ fromFret: 7, toFret: 5, startTick: 1920 - 230, endTick: 1920, kind: "out" });
    expect(t.events).toHaveLength(2);
  });

  test("two voices on one string at one tick: the first voice's note is kept", () => {
    const t = tl([[[beat(0, BAR, [note(3, 5)])], [beat(0, BAR, [note(3, 7)])]]]);
    expect(t.events.map((e) => [e.id, e.fret, e.src.voice])).toEqual([["0/3", 5, 0]]);
  });
});

describe("compile: let ring", () => {
  test("let ring sounds to the end of its bar, never across an unmarked bar line", () => {
    const t = tl([[[beat(0, Q, [note(3, 5, { letRing: true })]), beat(Q, 3 * Q, [])]], [[beat(0, BAR, [])]]]);
    expect(byId(t, "0/3").duration).toBe(BAR);
  });

  test("let ring stops at the next event on its string, and a note ending on the bar line stays put", () => {
    const t = tl([
      [
        [
          beat(0, Q, [note(3, 5, { letRing: true })]),
          beat(Q, Q, []),
          beat(2 * Q, Q, [note(3, 7)]),
          beat(3 * Q, Q, [note(2, 5, { letRing: true })]),
        ],
      ],
      [[beat(0, BAR, [])]],
    ]);
    expect(byId(t, "0/3").duration).toBe(2 * Q);
    expect(byId(t, "2880/2").duration).toBe(Q);
  });
});

describe("compile: slides and vibrato", () => {
  test("slide and vibrato timing measure 120 ms and 150 ms across a mid-bar tempo change", () => {
    const t = tl(
      [
        [
          [beat(0, Q, []), beat(Q, 1020, [note(3, 5, { link: "slideLegato" })]), beat(1980, 1860, [note(3, 7)])],
          [beat(0, 1800, []), beat(1800, Q, [note(2, 5, { vibrato: "slight" })]), beat(2760, 1080, [])],
        ],
      ],
      [{ tempoChanges: [{ tick: 0, bpm: 120 }, { tick: 1920, bpm: 60 }] }],
    );
    // The slide ends at 1980: 60 ticks at 60 bpm (62.5 ms) plus 57.5 ms at 120 bpm (110.4 ticks).
    expect(byId(t, "960/3").slide).toEqual({ fromFret: 5, toFret: 7, startTick: 1020 - 170, endTick: 1020, kind: "legato" });
    expect(byId(t, "1980/3").via).toBe("slide");
    // Vibrato from 1800: 120 ticks at 120 bpm (62.5 ms) plus 87.5 ms at 60 bpm (84 ticks).
    expect(byId(t, "1800/2").vibrato).toEqual({ depth: "slight", startTick: 204 });
  });

  test("slides in and out travel two frets, clamped to fret 0 and the instrument's last fret", () => {
    const inst: Instrument = { ...STANDARD, frets: 22 };
    const n = (s: number, f: number, extra: Parameters<typeof note>[2]) => note(s, f, extra, inst);
    const t = tl(
      [
        [
          [
            beat(0, Q, [n(1, 1, { slideIn: "below" }), n(2, 5, { slideIn: "above" })]),
            beat(Q, Q, [n(1, 1, { slideOut: "down" }), n(2, 5, { slideOut: "up" })]),
            beat(2 * Q, Q, [n(1, 21, { slideIn: "above" }), n(2, 5, { slideIn: "below" })]),
            beat(3 * Q, Q, [n(1, 22, { slideOut: "up" }), n(2, 5, { slideOut: "down" })]),
          ],
        ],
      ],
      [],
      inst,
    );
    const slide = (id: string): [number, number, number, number] => {
      const s = byId(t, id).slide;
      return [s?.fromFret ?? -1, s?.toFret ?? -1, s?.startTick ?? -1, s?.endTick ?? -1];
    };
    // 120 ms at 120 bpm is 230.4 ticks, under 25% of a quarter (240).
    expect(slide("0/1")).toEqual([0, 1, 0, 230]);
    expect(slide("0/2")).toEqual([7, 5, 0, 230]);
    expect(slide("960/1")).toEqual([1, 0, 730, 960]);
    expect(slide("960/2")).toEqual([5, 7, 730, 960]);
    expect(slide("1920/1")).toEqual([22, 21, 0, 230]);
    expect(slide("1920/2")).toEqual([3, 5, 0, 230]);
    expect(slide("2880/1")).toEqual([22, 22, 730, 960]);
    expect(slide("2880/2")).toEqual([5, 3, 730, 960]);
  });

  test("a slide on an event too short for a 1-tick slide is dropped; a legato destination is still via slide", () => {
    const t = tl([
      [
        [
          beat(0, 1, [note(3, 5, { slideOut: "down" }), note(4, 5, { link: "slideLegato" })]),
          beat(1, 2, [note(3, 5, { slideIn: "below" }), note(4, 7)]),
          beat(3, BAR - 3, []),
        ],
      ],
    ]);
    expect(byId(t, "0/3").slide).toBeUndefined();
    expect(byId(t, "0/4").slide).toBeUndefined();
    expect(byId(t, "1/4").via).toBe("slide");
    expect(byId(t, "1/3").slide).toEqual({ fromFret: 3, toFret: 5, startTick: 0, endTick: 1, kind: "in" });
  });

  test("shift slides re-pick the destination, taps beat hammers, a link with no destination does nothing", () => {
    const t = tl([
      [
        [
          beat(0, Q, [note(4, 5, { link: "slideShift" })]),
          beat(Q, Q, [note(4, 7, { link: "hammer" })]),
          beat(2 * Q, Q, [note(4, 9, { tap: true, link: "slideLegato" })]),
          beat(3 * Q, E8, [note(4, 12, { tap: true })]),
          beat(3 * Q + E8, E8, [note(4, 7, { link: "pull" })]),
        ],
      ],
    ]);
    expect(t.events.map((e) => [e.id, e.via])).toEqual([
      ["0/4", "pick"],
      ["960/4", "pick"],
      ["1920/4", "tap"],
      ["2880/4", "tap"],
      ["3360/4", "pick"],
    ]);
    expect(byId(t, "0/4").slide).toEqual({ fromFret: 5, toFret: 7, startTick: 730, endTick: 960, kind: "shift" });
    expect(byId(t, "1920/4").slide?.kind).toBe("legato");
  });
});
