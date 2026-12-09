import type {
  BackingOptions,
  BackingPlan,
  ChordSymbol,
  Groove,
  Instrument,
  Progression,
  ProgressionChord,
  StrumPattern,
  TimeSignature,
  Voicing,
} from "@gt/contracts";
import { TUNINGS, makeInstrument, selectVoicings, voicings } from "@gt/fretboard";
import { fcParams } from "@gt/testkit";
import { parseChord, pc } from "@gt/theory";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parsePattern } from "../../src/strum/index.js";
import { GROOVES, MAX_BACKING_BARS, backing } from "../../src/backing/index.js";

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a value");
  return value;
}

const guitar: Instrument = (() => {
  const r = makeInstrument(TUNINGS.standard.tuning, 0, 22);
  if (!r.ok) throw new Error("instrument");
  return r.value;
})();

function chord(text: string): ChordSymbol {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`chord ${text}: ${r.reason}`);
  return r.value;
}

const NAMES = ["C", "G", "Am", "F", "Dm", "E7", "C/E", "G/B"] as const;
const CANDIDATES: Record<string, Voicing[]> = {};
for (const name of NAMES) {
  const r = voicings(guitar, chord(name));
  if (!r.ok || r.value.length === 0) throw new Error(`voicings ${name}`);
  CANDIDATES[name] = r.value;
}

/** First candidate per chord: cheap, valid, deterministic. */
function firstVoicings(names: readonly string[]): Voicing[] {
  return names.map((n) => must(must(CANDIDATES[n])[0]));
}

function strumFor(meter: TimeSignature, slotsPerBeat: 2 | 3 | 4, swing = 50): StrumPattern {
  const compound = meter[1] === 8 && meter[0] > 3 && meter[0] % 3 === 0;
  const beats = compound ? meter[0] / 3 : meter[0];
  const slots = beats * slotsPerBeat;
  const text = Array.from({ length: slots }, (_, j) => (j % 2 === 0 ? "D" : "U")).join("");
  const r = parsePattern(text, { meter, slotsPerBeat, swing });
  if (!r.ok) throw new Error(`pattern ${text}: ${r.reason}`);
  return r.value;
}

function beatsPerBar(meter: TimeSignature): number {
  return meter[1] === 8 && meter[0] > 3 && meter[0] % 3 === 0 ? meter[0] / 3 : meter[0];
}

function barTicksOf(meter: TimeSignature): number {
  const compound = meter[1] === 8 && meter[0] > 3 && meter[0] % 3 === 0;
  return compound ? beatsPerBar(meter) * 1440 : (meter[0] * 3840) / meter[1];
}

function beatTicksOf(meter: TimeSignature): number {
  return barTicksOf(meter) / beatsPerBar(meter);
}

function run(
  names: readonly string[],
  beats: readonly number[],
  groove: Groove,
  over: Partial<BackingOptions> = {},
  strumSpb: 2 | 3 | 4 = 2,
): BackingPlan {
  const progression: Progression = {
    meter: groove.meter,
    chords: names.map((n, i): ProgressionChord => ({ chord: chord(n), beats: must(beats[i]) })),
  };
  const opts: BackingOptions = {
    strum: strumFor(groove.meter, strumSpb),
    voicings: firstVoicings(names),
    instrument: guitar,
    seed: 1,
    ...over,
  };
  const r = backing(progression, groove, opts);
  if (!r.ok) throw new Error(`backing failed: ${r.reason}`);
  return r.value;
}

function grooveById(id: string): Groove {
  const g = GROOVES.find((x) => x.id === id);
  if (!g) throw new Error(`no groove ${id}`);
  return g;
}

const anyGroove = fc.constantFrom(...GROOVES);

/** A random progression of the fixed chord set; beats are whole beats up to two bars per chord. */
function progressionArb(groove: Groove) {
  const bpb = beatsPerBar(groove.meter);
  return fc.array(
    fc.record({
      name: fc.constantFrom(...NAMES),
      beats: fc.integer({ min: 1, max: bpb * 2 }),
    }),
    { minLength: 1, maxLength: 6 },
  );
}

describe("backing", () => {
  it("BK-1 all hit times lie inside their bar (property over random progressions and every groove)", () => {
    fc.assert(
      fc.property(
        anyGroove.chain((g) =>
          fc.tuple(
            fc.constant(g),
            progressionArb(g),
            fc.integer({ min: 1, max: 3 }),
            fc.integer({ min: 50, max: 75 }),
            fc.constantFrom<2 | 3 | 4>(2, 3, 4),
          ),
        ),
        ([base, prog, passes, swing, strumSpb]) => {
          const groove: Groove = { ...base, swing };
          const plan = run(
            prog.map((p) => p.name),
            prog.map((p) => p.beats),
            groove,
            { passes, strum: strumFor(groove.meter, strumSpb, swing) },
          );
          const bt = barTicksOf(groove.meter);
          const totalBeats = prog.reduce((s, p) => s + p.beats, 0);
          const passBars = Math.ceil(totalBeats / beatsPerBar(groove.meter));
          expect(plan.bars).toBe(passBars * passes);
          expect(plan.ppq).toBe(960);
          const end = plan.bars * bt;
          expect(plan.drums.length).toBeGreaterThan(0);
          // Per bar: every bar holds exactly the groove's hits, so none strays into another bar or past the end.
          const perBarHits = [groove.kick, groove.snare, groove.hat].reduce(
            (n, grid) => n + grid.filter((step) => step > 0).length,
            0,
          );
          let inBars = 0;
          for (let b = 0; b < plan.bars; b++) {
            const inBar = plan.drums.filter((h) => h.tick >= b * bt && h.tick < (b + 1) * bt);
            expect(inBar).toHaveLength(perBarHits);
            inBars += inBar.length;
          }
          expect(inBars).toBe(plan.drums.length);
          for (const h of plan.drums) {
            expect(h.tick).toBeGreaterThanOrEqual(0);
            expect(h.tick).toBeLessThan(end);
            expect(h.velocity).toBeGreaterThan(0);
            expect(h.velocity).toBeLessThanOrEqual(1);
          }
          for (const e of [...plan.comping, ...plan.bass]) {
            const barIndex = Math.floor(e.tick / bt);
            expect(e.tick).toBeGreaterThanOrEqual(0);
            expect(barIndex).toBeLessThan(plan.bars);
            expect(e.duration).toBeGreaterThan(0);
            expect(e.tick + e.duration).toBeLessThanOrEqual((barIndex + 1) * bt);
            expect(e.velocity).toBeGreaterThan(0);
            expect(e.velocity).toBeLessThanOrEqual(1);
          }
        },
      ),
      fcParams,
    );
  }, 60_000);

  it("BK-2 the bass plays only chord roots in v1 (slash chords play the root, not the bass note)", () => {
    const check = (names: readonly string[], beats: readonly number[], groove: Groove) => {
      const plan = run(names, beats, groove);
      const bt = beatTicksOf(groove.meter);
      expect(plan.bass.length).toBeGreaterThan(0);
      for (const note of plan.bass) {
        // Oracle: find the chord at the note's tick from the beat list.
        let beatPos = Math.floor(note.tick / bt);
        const passBeats = beats.reduce((s, b) => s + b, 0);
        const passBars = Math.ceil(passBeats / beatsPerBar(groove.meter));
        beatPos %= passBars * beatsPerBar(groove.meter);
        let acc = 0;
        let idx = names.length - 1;
        for (let i = 0; i < beats.length; i++) {
          acc += must(beats[i]);
          if (beatPos < acc) {
            idx = i;
            break;
          }
        }
        const root = chord(must(names[idx])).root;
        expect(note.midi % 12).toBe(pc(root));
        expect(note.midi).toBeGreaterThanOrEqual(28);
        expect(note.midi).toBeLessThanOrEqual(39);
      }
    };
    check(["C/E", "G/B", "Am", "F"], [4, 4, 4, 4], grooveById("rock"));
    for (const g of GROOVES) {
      const bpb = beatsPerBar(g.meter);
      check(["C", "G/B", "Dm", "E7"], [bpb, bpb, bpb, bpb], g);
    }
    fc.assert(
      fc.property(
        anyGroove.chain((g) => fc.tuple(fc.constant(g), progressionArb(g))),
        ([groove, prog]) =>
          check(
            prog.map((p) => p.name),
            prog.map((p) => p.beats),
            groove,
          ),
      ),
      fcParams,
    );
  }, 60_000);

  describe("BK-3 a chord lasting half a bar changes the comping and bass at the half bar", () => {
    const names = ["C", "G"] as const;
    const half = 1920;
    const midiOf = (v: Voicing): number[] =>
      v.frets.flatMap((f, i) => (f === null ? [] : [must(guitar.tuning[i]) + f]));

    const cases: { label: string; groove: string; pattern: string }[] = [
      { label: "rock, all-down strum", groove: "rock", pattern: "DDDDDDDD" },
      { label: "half-time (no kick at the half bar), all-down strum", groove: "half-time", pattern: "DDDDDDDD" },
      { label: "half-time, strum with no contact at the half bar", groove: "half-time", pattern: "D.D...D." },
      { label: "rock, strum with no contact at the half bar", groove: "rock", pattern: "D..D..D." },
      { label: "four-on-the-floor, strum with no contact at the half bar", groove: "four-on-the-floor", pattern: "D.D...D." },
    ];

    for (const c of cases) {
      it(c.label, () => {
        const groove = grooveById(c.groove);
        const cands = names.map((n) => must(CANDIDATES[n]));
        const sel = selectVoicings(names.map(chord), cands, { loop: true });
        if (!sel.ok) throw new Error("selectVoicings");
        const parsed = parsePattern(c.pattern, { meter: [4, 4], slotsPerBeat: 2 });
        if (!parsed.ok) throw new Error("pattern");
        const plan = run(names, [2, 2], groove, { voicings: sel.value.voicings, strum: parsed.value });
        const cSet = [...midiOf(must(sel.value.voicings[0]))].sort((x, y) => x - y);
        const gSet = [...midiOf(must(sel.value.voicings[1]))].sort((x, y) => x - y);
        expect(cSet).not.toEqual(gSet);

        const before = plan.comping.filter((s) => s.tick < half);
        const after = plan.comping.filter((s) => s.tick >= half);
        expect(before.length).toBeGreaterThan(0);
        expect(must(plan.comping[0]).tick).toBe(0);
        for (const s of before) {
          expect(s.tick + s.duration).toBeLessThanOrEqual(half);
          expect(s.midi.every((m) => cSet.includes(m))).toBe(true);
        }
        for (const s of after) expect(s.midi.every((m) => gSet.includes(m))).toBe(true);
        // One comping strum with the new voicing starts exactly at the half bar (no doubling).
        const atHalf = plan.comping.filter((s) => s.tick === half);
        expect(atHalf).toHaveLength(1);
        expect([...must(atHalf[0]).midi].sort((x, y) => x - y)).toEqual(gSet);
        expect(must(atHalf[0]).dir).toBe("down");

        // One bass note with the new root starts exactly at the half bar (no doubling).
        const bassBefore = plan.bass.filter((n) => n.tick < half);
        expect(bassBefore.length).toBeGreaterThan(0);
        expect(must(plan.bass[0]).tick).toBe(0);
        for (const n of bassBefore) {
          expect(n.midi % 12).toBe(0);
          expect(n.tick + n.duration).toBeLessThanOrEqual(half);
        }
        for (const n of plan.bass.filter((x) => x.tick >= half && x.tick < 2 * half)) expect(n.midi % 12).toBe(7);
        const bassAtHalf = plan.bass.filter((n) => n.tick === half);
        expect(bassAtHalf).toHaveLength(1);
        expect(must(bassAtHalf[0]).midi % 12).toBe(7);
      });
    }
  });

  it("BK-4 same inputs and seed give the same plan (property over random progressions and every groove)", () => {
    fc.assert(
      fc.property(
        anyGroove.chain((g) =>
          fc.tuple(
            fc.constant(g),
            progressionArb(g),
            fc.integer({ min: 1, max: 3 }),
            fc.integer({ min: 0, max: 2 ** 31 }),
            fc.integer({ min: 0, max: 2 ** 31 }),
          ),
        ),
        ([groove, prog, passes, seed, otherSeed]) => {
          const names = prog.map((p) => p.name);
          const beats = prog.map((p) => p.beats);
          const progression: Progression = {
            meter: groove.meter,
            chords: names.map((n, i) => ({ chord: chord(n), beats: must(beats[i]) })),
          };
          const opts: BackingOptions = {
            strum: strumFor(groove.meter, 2),
            voicings: firstVoicings(names),
            instrument: guitar,
            seed,
            passes,
          };
          const snapshot = JSON.stringify({ progression, groove, opts });
          const a = backing(progression, groove, opts);
          const b = backing(progression, groove, opts);
          expect(a).toEqual(b);
          // v1 has no variation: the seed never changes the plan.
          const c = backing(progression, groove, { ...opts, seed: otherSeed });
          expect(c).toEqual(a);
          // Inputs are not mutated.
          expect(JSON.stringify({ progression, groove, opts })).toBe(snapshot);
          // Mutating a result never reaches the next call.
          if (a.ok) a.value.drums.length = 0;
          const d = backing(progression, groove, opts);
          expect(d).toEqual(b);
        },
      ),
      fcParams,
    );
  }, 60_000);

  it("BK-5 swing is ignored for 6/8 and applies to 4/4 and 3/4", () => {
    const names = ["C", "G"];
    // Built-in 6/8 grooves: any swing value gives the straight plan.
    for (const g of GROOVES.filter((x) => x.meter[0] === 6 && x.meter[1] === 8)) {
      const straight = run(names, [2, 2], { ...g, swing: 50 });
      for (const swing of [55, 62, 66.7, 75]) {
        expect(run(names, [2, 2], { ...g, swing })).toEqual(straight);
      }
    }
    // Custom 6/8 grooves on every slot grid, and a swung comping pattern, are also straight.
    fc.assert(
      fc.property(
        fc.constantFrom<2 | 3 | 4>(2, 3, 4),
        fc.integer({ min: 50, max: 75 }),
        (spb, swing) => {
          const n = 2 * spb;
          const grid = (at: number[]): Groove["kick"] => Array.from({ length: n }, (_, j) => (at.includes(j) ? 2 : 0));
          const custom: Groove = {
            id: "custom",
            name: "custom",
            meter: [6, 8],
            slotsPerBeat: spb,
            swing,
            kick: grid([0]),
            snare: grid([spb]),
            hat: Array.from({ length: n }, (): 1 => 1),
          };
          const swungStrum = strumFor([6, 8], spb, swing);
          const a = run(names, [2, 2], custom, { strum: swungStrum }, spb);
          const b = run(
            names,
            [2, 2],
            { ...custom, swing: 50 },
            { strum: strumFor([6, 8], spb, 50) },
            spb,
          );
          expect(a).toEqual(b);
        },
      ),
      fcParams,
    );
    // Swing does move eighth-note hits in 4/4 and 3/4.
    for (const [id, bpb] of [["shuffle", 4], ["waltz", 3]] as const) {
      const g = grooveById(id);
      const straight = run(["C"], [bpb], { ...g, swing: 50 });
      const swung = run(["C"], [bpb], { ...g, swing: 70 });
      expect(swung.drums.map((h) => h.tick)).not.toEqual(straight.drums.map((h) => h.tick));
    }
  }, 60_000);

  it("groove data: ten frozen grooves with unique ids, the stated meters, and grids that fit the bar", () => {
    expect(GROOVES).toHaveLength(10);
    expect(new Set(GROOVES.map((g) => g.id)).size).toBe(10);
    const count = (m: TimeSignature) => GROOVES.filter((g) => g.meter[0] === m[0] && g.meter[1] === m[1]).length;
    expect(count([4, 4])).toBe(6);
    expect(count([3, 4])).toBe(2);
    expect(count([6, 8])).toBe(2);
    for (const g of GROOVES) {
      const slots = beatsPerBar(g.meter) * g.slotsPerBeat;
      expect(g.name.length).toBeGreaterThan(0);
      expect(g.kick).toHaveLength(slots);
      expect(g.snare).toHaveLength(slots);
      expect(g.hat).toHaveLength(slots);
      expect(g.kick.some((s) => s > 0)).toBe(true);
      expect(Object.isFrozen(g)).toBe(true);
      expect(Object.isFrozen(g.kick)).toBe(true);
    }
    for (const id of ["rock", "half-time", "shuffle", "sixteenth-funk", "four-on-the-floor", "soft"]) {
      expect(grooveById(id).meter).toEqual([4, 4]);
    }
  });

  it("typed failures: empty progression, meter mismatch, voicing count mismatch", () => {
    const groove = grooveById("rock");
    const names = ["C", "G"];
    const base: Progression = {
      meter: [4, 4],
      chords: names.map((n) => ({ chord: chord(n), beats: 4 })),
    };
    const opts: BackingOptions = {
      strum: strumFor([4, 4], 2),
      voicings: firstVoicings(names),
      instrument: guitar,
      seed: 1,
    };
    expect(backing({ ...base, chords: [] }, groove, { ...opts, voicings: [] })).toMatchObject({
      ok: false,
      reason: "empty-progression",
    });
    expect(backing({ ...base, meter: [3, 4] }, groove, opts)).toMatchObject({ ok: false, reason: "meter-mismatch" });
    expect(backing(base, grooveById("waltz"), opts)).toMatchObject({ ok: false, reason: "meter-mismatch" });
    expect(backing(base, groove, { ...opts, strum: strumFor([3, 4], 2) })).toMatchObject({
      ok: false,
      reason: "meter-mismatch",
    });
    expect(backing(base, groove, { ...opts, voicings: firstVoicings(["C"]) })).toMatchObject({
      ok: false,
      reason: "voicing-count-mismatch",
    });
  });

  it("caps the total length at MAX_BACKING_BARS", () => {
    const plan = run(["C"], [4], grooveById("rock"), { passes: 5000 });
    expect(plan.bars).toBe(MAX_BACKING_BARS);
    expect(MAX_BACKING_BARS).toBe(1000);
  });
});
