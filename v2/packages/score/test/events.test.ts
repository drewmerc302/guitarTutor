import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams, rng } from "@gt/testkit";
import type { Score, ScoreEvent, ScoreFromEventsMeta } from "@gt/contracts";
import { scoreFromEvents, unroll, validate } from "../src/index.js";
import { E8, Q, S16, WHOLE, barTicks, firstTrack, instrument, note } from "./helpers.js";

const std = instrument();

function meta(extra: Partial<ScoreFromEventsMeta> = {}): ScoreFromEventsMeta {
  return { title: "Generated", instrument: std, timeSig: [4, 4], bpm: 120, generator: "exercise", ...extra };
}

function build(events: ScoreEvent[], m: ScoreFromEventsMeta = meta()): Score {
  const r = scoreFromEvents(events, m);
  if (!r.ok) throw new Error(`scoreFromEvents failed: ${r.reason} ${r.message ?? ""}`);
  return r.value;
}

function ev(tick: number, duration: number, ...notes: ReturnType<typeof note>[]): ScoreEvent {
  return { tick, duration, notes };
}

describe("scoreFromEvents", () => {
  test("builds a single-track score with metadata, one master bar per bar and rests in the gaps", () => {
    const score = build([ev(0, Q, note(std, 3, 2)), ev(Q, Q, note(std, 2, 3)), ev(3 * Q, Q, note(std, 1, 0))], meta({
      key: { tonic: { letter: "G", accidental: 0 }, mode: "ionian" },
      trackName: "Lead",
    }));
    expect(score.title).toBe("Generated");
    expect(score.source).toEqual({ kind: "generated", generator: "exercise" });
    expect(score.tracks).toHaveLength(1);
    const track = firstTrack(score);
    expect(track.name).toBe("Lead");
    expect(track.isPercussion).toBe(false);
    expect(track.instrument).toEqual(std);
    expect(track.instrument).not.toBe(std);
    expect(score.masterBars).toEqual([
      {
        timeSig: [4, 4],
        tempoChanges: [{ tick: 0, bpm: 120 }],
        key: { tonic: { letter: "G", accidental: 0 }, mode: "ionian" },
      },
    ]);
    const beats = track.bars[0]?.voices[0] ?? [];
    expect(beats.map((b) => [b.tick, b.duration, b.rest])).toEqual([
      [0, Q, false],
      [Q, Q, false],
      [2 * Q, Q, true],
      [3 * Q, Q, false],
    ]);
    expect(validate(score)).toEqual([]);
  });

  test("the bar count defaults to what the events need, at least one, and meta.bars sets it", () => {
    expect(build([]).masterBars).toHaveLength(1);
    expect(firstTrack(build([])).bars[0]?.voices[0]).toEqual([
      { tick: 0, duration: WHOLE, notes: [], rest: true },
    ]);
    const three = build([ev(2 * WHOLE + Q, Q, note(std, 1, 0))]);
    expect(three.masterBars).toHaveLength(3);
    expect(firstTrack(three).bars).toHaveLength(3);
    expect(validate(three)).toEqual([]);
    const four = build([ev(0, Q, note(std, 1, 0))], meta({ bars: 4 }));
    expect(four.masterBars).toHaveLength(4);
    expect(four.masterBars.map((m) => m.tempoChanges.length)).toEqual([1, 0, 0, 0]);
    expect(validate(four)).toEqual([]);
  });

  test("the time signature sets the bar length (6/8)", () => {
    const score = build([ev(0, 3 * E8, note(std, 2, 1))], meta({ timeSig: [6, 8], bars: 2 }));
    expect(barTicks([6, 8])).toBe(2880);
    expect(firstTrack(score).bars[0]?.voices[0]?.map((b) => [b.tick, b.duration])).toEqual([
      [0, 1440],
      [1440, 1440],
    ]);
    expect(validate(score)).toEqual([]);
  });

  test("events are sorted by tick, whatever the input order", () => {
    const a = ev(0, Q, note(std, 3, 2));
    const b = ev(Q, Q, note(std, 2, 3));
    expect(build([b, a])).toEqual(build([a, b]));
  });

  test("an event that crosses a bar line is split and tied, one tie per note", () => {
    const score = build([ev(3 * Q, 2 * Q, note(std, 2, 3), note(std, 4, 5))], meta({ bars: 2 }));
    const bar0 = firstTrack(score).bars[0]?.voices[0] ?? [];
    const bar1 = firstTrack(score).bars[1]?.voices[0] ?? [];
    expect(bar0.map((b) => [b.tick, b.duration, b.rest])).toEqual([
      [0, 3 * Q, true],
      [3 * Q, Q, false],
    ]);
    expect(bar1.map((b) => [b.tick, b.duration, b.rest])).toEqual([
      [0, Q, false],
      [Q, 3 * Q, true],
    ]);
    const origin = 1; // beat index of the first piece in bar 0
    expect(bar1[0]?.notes.map((n) => [n.string, n.fret, n.midi, n.tieFrom])).toEqual([
      [2, 3, 62, { bar: 0, voice: 0, beat: origin, string: 2 }],
      [4, 5, 55, { bar: 0, voice: 0, beat: origin, string: 4 }],
    ]);
    expect(validate(score)).toEqual([]);
  });

  test("an event longer than a bar ties through every bar it covers, chords and text only on the first piece", () => {
    const e: ScoreEvent = {
      tick: Q,
      duration: 2 * WHOLE + Q,
      notes: [note(std, 3, 2, { accent: 1 })],
      chord: { root: { letter: "A", accidental: 0 }, quality: "m" },
      text: "hold",
    };
    const score = build([e], meta({ bars: 3 }));
    const pieces = [0, 1, 2].map((b) => (firstTrack(score).bars[b]?.voices[0] ?? []).filter((x) => !x.rest));
    expect(pieces.map((p) => p.map((x) => [x.tick, x.duration]))).toEqual([[[Q, 3 * Q]], [[0, WHOLE]], [[0, 2 * Q]]]);
    expect(pieces[0]?.[0]?.chord).toBeDefined();
    expect(pieces[0]?.[0]?.text).toBe("hold");
    expect(pieces[1]?.[0]?.chord).toBeUndefined();
    expect(pieces[2]?.[0]?.text).toBeUndefined();
    expect(pieces[0]?.[0]?.notes[0]?.accent).toBe(1);
    expect(pieces[1]?.[0]?.notes[0]?.accent).toBe(0);
    expect(pieces[1]?.[0]?.notes[0]?.tieFrom).toEqual({ bar: 0, voice: 0, beat: 1, string: 3 });
    expect(pieces[2]?.[0]?.notes[0]?.tieFrom).toEqual({ bar: 1, voice: 0, beat: 0, string: 3 });
    expect(validate(score)).toEqual([]);
  });

  test("a grace beat sits before the beat at its tick and takes no bar time", () => {
    const grace: ScoreEvent = { tick: Q, duration: S16, notes: [note(std, 2, 1)], grace: "before" };
    const score = build([ev(0, Q, note(std, 3, 2)), grace, ev(Q, 3 * Q, note(std, 2, 3))]);
    const beats = firstTrack(score).bars[0]?.voices[0] ?? [];
    expect(beats.map((b) => [b.tick, b.grace ?? null])).toEqual([
      [0, null],
      [Q, "before"],
      [Q, null],
    ]);
    expect(validate(score)).toEqual([]);
  });

  test("huge meta.bars or event ticks fail with invalid-meta without allocating", () => {
    expect(scoreFromEvents([], meta({ bars: 4e9 }))).toMatchObject({ ok: false, reason: "invalid-meta" });
    expect(scoreFromEvents([], meta({ bars: 10_001 }))).toMatchObject({ ok: false, reason: "invalid-meta" });
    expect(scoreFromEvents([], meta({ bars: 10_000 })).ok).toBe(true);
    expect(scoreFromEvents([ev(WHOLE * 3_000_000, Q, note(std, 1, 0))], meta())).toMatchObject({ ok: false, reason: "invalid-meta" });
    expect(scoreFromEvents([ev(0, WHOLE * 3_000_000, note(std, 1, 0))], meta())).toMatchObject({ ok: false, reason: "invalid-meta" });
    expect(scoreFromEvents([ev(1e300, Q, note(std, 1, 0))], meta())).toMatchObject({ ok: false, reason: "invalid-meta" });
  });

  test("an event with no notes becomes a rest that keeps its chord symbol", () => {
    const e: ScoreEvent = { tick: 0, duration: WHOLE, notes: [], chord: { root: { letter: "C", accidental: 0 }, quality: "maj" } };
    const beats = firstTrack(build([e])).bars[0]?.voices[0] ?? [];
    expect(beats).toHaveLength(1);
    expect(beats[0]).toMatchObject({ rest: true, notes: [], chord: { quality: "maj" } });
  });

  test("invalid meta fails with invalid-meta", () => {
    const bad: Partial<ScoreFromEventsMeta>[] = [
      { timeSig: [0, 4] },
      { timeSig: [4, 3] },
      { timeSig: [2.5, 4] },
      { bpm: 0 },
      { bpm: Number.NaN },
      { bars: 0 },
      { bars: 1.5 },
      { instrument: { tuning: [40, 45, 50], capo: 0, frets: 24 } },
      { instrument: { tuning: [64, 59, 55, 50, 45, 40], capo: 30, frets: 24 } },
    ];
    for (const b of bad) {
      expect(scoreFromEvents([], meta(b))).toMatchObject({ ok: false, reason: "invalid-meta" });
    }
  });

  test("events past meta.bars, or malformed events, fail with invalid-meta", () => {
    expect(scoreFromEvents([ev(WHOLE, Q, note(std, 1, 0))], meta({ bars: 1 }))).toMatchObject({
      ok: false,
      reason: "invalid-meta",
    });
    expect(scoreFromEvents([ev(-1, Q, note(std, 1, 0))], meta())).toMatchObject({ ok: false, reason: "invalid-meta" });
    expect(scoreFromEvents([ev(0, 0, note(std, 1, 0))], meta())).toMatchObject({ ok: false, reason: "invalid-meta" });
    expect(scoreFromEvents([ev(0.5, Q, note(std, 1, 0))], meta())).toMatchObject({ ok: false, reason: "invalid-meta" });
  });

  test("overlapping events fail with events-overlap", () => {
    expect(scoreFromEvents([ev(0, 2 * Q, note(std, 1, 0)), ev(Q, Q, note(std, 2, 0))], meta())).toMatchObject({
      ok: false,
      reason: "events-overlap",
    });
    expect(scoreFromEvents([ev(0, Q, note(std, 1, 0)), ev(0, Q, note(std, 2, 0))], meta())).toMatchObject({
      ok: false,
      reason: "events-overlap",
    });
    expect(scoreFromEvents([ev(0, Q, note(std, 2, 0), note(std, 2, 3))], meta())).toMatchObject({
      ok: false,
      reason: "events-overlap",
    });
  });

  test("a note whose midi is not tuning + capo + fret fails with invalid-meta", () => {
    expect(scoreFromEvents([ev(0, Q, note(std, 1, 0, { midi: 99 }))], meta())).toMatchObject({
      ok: false,
      reason: "invalid-meta",
    });
    const capo = instrument(2);
    expect(scoreFromEvents([ev(0, Q, note(std, 1, 0, { midi: 64 }))], meta({ instrument: capo }))).toMatchObject({
      ok: false,
      reason: "invalid-meta",
    });
    expect(scoreFromEvents([ev(0, Q, note(capo, 1, 0))], meta({ instrument: capo })).ok).toBe(true);
  });

  test("a fret off the neck, or a string the instrument lacks, fails with fret-out-of-range", () => {
    expect(scoreFromEvents([ev(0, Q, note(std, 1, 0, { fret: 25 }))], meta())).toMatchObject({
      ok: false,
      reason: "fret-out-of-range",
    });
    expect(scoreFromEvents([ev(0, Q, note(std, 1, 0, { fret: -1 }))], meta())).toMatchObject({
      ok: false,
      reason: "fret-out-of-range",
    });
    expect(scoreFromEvents([ev(0, Q, note(std, 1, 0, { string: 7 }))], meta())).toMatchObject({
      ok: false,
      reason: "fret-out-of-range",
    });
  });

  test("scoreFromEvents: the output of random event lists validates with no error-level issues", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 31 - 1 }), (seed) => {
        const r = rng(seed);
        const sig = r.pick([[4, 4], [3, 4], [6, 8], [5, 4]] as const);
        const len = barTicks([sig[0], sig[1]]);
        const nBars = r.int(1, 3);
        const end = nBars * len;
        const events: ScoreEvent[] = [];
        let t = 0;
        let sounding = 0;
        for (;;) {
          t += r.pick([0, 0, S16, E8]);
          if (t >= end) break;
          const d = Math.min(r.pick([S16, E8, Q, 2 * Q, len + Q]), end - t);
          const count = r.int(1, 3);
          const strings = new Set<number>();
          while (strings.size < count) strings.add(r.int(1, 6));
          events.push(ev(t, d, ...[...strings].map((s) => note(std, s, r.int(0, 12)))));
          sounding += d * count;
          t += d;
        }
        const m = meta({ timeSig: [sig[0], sig[1]], bars: nBars });
        const frozen = JSON.parse(JSON.stringify(events)) as ScoreEvent[];
        const out = build(events, m);
        expect(events).toEqual(frozen);
        const issues = validate(out);
        expect(issues.filter((i) => i.severity === "error")).toEqual([]);
        expect(issues).toEqual([]);
        // Every tick of every note is accounted for.
        const noteTicks = firstTrack(out)
          .bars.flatMap((b) => b.voices.flat())
          .reduce((sum, b) => sum + b.duration * b.notes.length, 0);
        expect(noteTicks).toBe(sounding);
        const u = unroll(out);
        expect(u.ok && u.value.bars.length).toBe(nBars);
      }),
      fcParams,
    );
  });
});
