import { describe, expect, test } from "vitest";
import type { Confidence, StrumPattern, Voicing } from "@gt/contracts";
import { authoredOpenShapes, cagedForms } from "@gt/fretboard";
import { STRUM_PATTERNS, parsePattern } from "@gt/generators";
import { initialTransport, positionAt, transport } from "@gt/timeline";
import { parseChord } from "@gt/theory";
import { chordDiagramVM, nowNextVM, strumGridVM, transportVM } from "../src/index.js";
import { prepare, std } from "./helpers.js";

function chord(text: string) {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`bad chord ${text}`);
  return r.value;
}

describe("chordDiagramVM", () => {
  test("VM-8 x32010 has base fret 1, three dots, two open marks, one muted mark, root flagged on string 5", () => {
    const c = chord("C");
    const shapes = authoredOpenShapes(c);
    const voicing = shapes.find((v: Voicing) => v.frets.join(",") === "0,1,0,2,3,") as Voicing;
    expect(voicing).toBeDefined();
    const vm = chordDiagramVM(c, voicing, 1, shapes.length);
    expect(vm.name).toBe("C");
    expect(vm.strings).toBe(6);
    expect(vm.baseFret).toBe(1);
    expect(vm.dots).toHaveLength(3);
    expect(vm.open).toEqual([1, 3]);
    expect(vm.muted).toEqual([6]);
    expect(vm.dots.filter((d) => d.isRoot).map((d) => d.string)).toEqual([5]);
    expect(vm.dots.map((d) => d.string).sort()).toEqual([2, 4, 5]);
    expect(vm.rows).toBeGreaterThanOrEqual(4);
    expect(vm.index).toBe(1);
    expect(vm.count).toBe(shapes.length);
    // Rows count from the base fret: fret 3 on string 5 is row 3.
    expect(vm.dots.find((d) => d.string === 5)?.row).toBe(3);
    expect(vm.dots.find((d) => d.string === 5)?.finger).toBe(3);
  });

  test("a slash chord is named with its bass and a barre chord starts at its base fret", () => {
    const f = chord("F");
    const shapes = cagedForms(std(), f);
    const bar = shapes.find((v) => v.barres.length > 0);
    if (bar === undefined) throw new Error("no barre shape for F");
    const vm = chordDiagramVM(f, bar, 1, shapes.length);
    expect(vm.barres).toHaveLength(bar.barres.length);
    expect(chordDiagramVM(chord("G/B"), bar, 1, 1).name).toBe("G/B");
  });
});

describe("nowNextVM", () => {
  const base = prepare("bend-full").timeline;
  const timeline = {
    ...base,
    chords: [
      { startTick: 0, endTick: 3840, chord: chord("Bm"), source: "file" as const },
      { startTick: 3840, endTick: 7680, chord: chord("G"), source: "file" as const },
    ],
  };

  test("current and next chord with diagrams and fractional bars remaining", () => {
    const vm = nowNextVM(timeline, 960);
    expect(vm.now?.name).toBe("Bm");
    expect(vm.next?.name).toBe("G");
    expect(vm.now?.diagram?.dots.length).toBeGreaterThan(0);
    expect(vm.next?.diagram?.name).toBe("G");
    // A quarter note into a 4/4 bar: the next change is three beats away.
    expect(vm.barsRemaining).toBeCloseTo(2880 / 3840, 9);
    const last = nowNextVM(timeline, 4000);
    expect(last.now?.name).toBe("G");
    expect(last.next).toBeNull();
  });

  test("no chord track gives an empty pair", () => {
    expect(nowNextVM(base, 0)).toEqual({ now: null, next: null, barsRemaining: 0 });
  });
});

describe("transportVM", () => {
  const timeline = prepare("blues-12bar-bm").timeline;
  const low: Confidence = { sequence: 1, timing: 0.4, articulation: 1 };
  const fine: Confidence = { sequence: 1, timing: 0.5, articulation: 1 };

  test("VM-10 disables the Time clock option when confidence.timing is below 0.5", () => {
    const state = initialTransport(timeline, { mode: "metric" });
    const pos = positionAt(state, 0);
    expect(transportVM(state, pos, { confidence: low }).enabled["clock-metric"]).toBe(false);
    expect(transportVM(state, pos, { confidence: fine }).enabled["clock-metric"]).toBe(true);
    expect(transportVM(state, pos, { confidence: low }).enabled["clock-step"]).toBe(true);
  });

  test("shows playing, speed, effective tempo, bar n of N, clock and count-in", () => {
    let state = initialTransport(timeline, { mode: "metric", countIn: 1 });
    state = transport(state, { type: "setSpeed", speed: 0.5, audioTime: 0 });
    const vm = transportVM(state, positionAt(state, 0), timeline);
    const bpm = timeline.tempo.points[0]?.bpm as number;
    expect(vm.playing).toBe(false);
    expect(vm.speed).toBe(0.5);
    expect(vm.tempo).toBeCloseTo(bpm * 0.5, 9);
    expect(vm.bar).toBe(1);
    expect(vm.barCount).toBe(timeline.bars.length);
    expect(vm.clockMode).toBe("metric");
    expect(vm.countIn).toBe(1);
    expect(vm.loop).toBeNull();
    expect(vm.enabled.play).toBe(true);
    expect(vm.enabled.pause).toBe(false);
    expect(vm.enabled["step-back"]).toBe(false);
    const playing = transportVM(transport(state, { type: "play", audioTime: 0 }), positionAt(state, 0), timeline);
    expect(playing.playing).toBe(true);
    expect(playing.enabled.pause).toBe(true);
  });

  test("the loop is shown in 1-based display bars with the exact ticks", () => {
    let state = initialTransport(timeline, { mode: "metric" });
    const a = timeline.bars[1]?.startTick as number;
    const b = timeline.bars[2]?.endTick as number;
    state = transport(state, { type: "setLoop", loop: { a, b }, audioTime: 0 });
    const vm = transportVM(state, positionAt(state, 0), timeline);
    expect(vm.loop).toEqual({ fromBar: 2, toBar: 3, fromTick: a, toTick: b });
  });

  test("step mode disables the speed and count-in controls", () => {
    const state = initialTransport(timeline, { mode: "step" });
    const vm = transportVM(state, positionAt(state, 0), timeline);
    expect(vm.clockMode).toBe("step");
    expect(vm.enabled.speed).toBe(false);
    expect(vm.enabled["count-in"]).toBe(false);
  });
});

describe("strumGridVM", () => {
  const preset = STRUM_PATTERNS.find((p) => p.id === "S05");
  const pattern: StrumPattern = (() => {
    if (preset === undefined) throw new Error("no strum preset");
    const parsed = parsePattern(preset.text, {
      meter: preset.meter,
      slotsPerBeat: preset.slotsPerBeat,
      swing: preset.swing,
      tripletHand: preset.tripletHand,
    });
    if (!parsed.ok) throw new Error(`bad preset ${parsed.reason}`);
    return parsed.value;
  })();

  test("slots carry direction, contact, accent, mute kind and count label; current follows the tick", () => {
    const stopped = strumGridVM(pattern, null);
    expect(stopped.current).toBeNull();
    expect(stopped.slotsPerBeat).toBe(2);
    expect(stopped.slots).toHaveLength(8);
    expect(stopped.slots.map((s) => s.countLabel)).toEqual(["1", "+", "2", "+", "3", "+", "4", "+"]);
    expect(stopped.slots.map((s) => s.dir)).toEqual(["down", "up", "down", "up", "down", "up", "down", "up"]);
    expect(stopped.slots.every((s) => s.contact && s.mute === "none")).toBe(true);
    expect(strumGridVM(pattern, 0).current).toBe(0);
    expect(strumGridVM(pattern, 1500).current).toBe(3);
    // The pattern repeats: one bar later is the same slot.
    expect(strumGridVM(pattern, 3840 + 1500).current).toBe(3);
  });

  test("mute kinds come from the slot's strike", () => {
    const muted = parsePattern("DxpU....", { meter: [4, 4], slotsPerBeat: 2 });
    if (!muted.ok) throw new Error("bad pattern");
    const vm = strumGridVM(muted.value, null);
    expect(vm.slots.map((s) => s.mute).slice(0, 4)).toEqual(["none", "chuck", "palm", "none"]);
    expect(vm.slots[4]?.contact).toBe(false);
  });
});
