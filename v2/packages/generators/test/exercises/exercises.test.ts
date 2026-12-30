import type {
  AccentRule,
  ArpeggioQualityId,
  Beat,
  ExerciseDirection,
  ExerciseInput,
  ExercisePattern,
  ExerciseRhythm,
  Instrument,
  Lens,
  LensPosition,
  NoteName,
  PickingStyle,
  ScaleId,
  Score,
  TimeSignature,
  TuningId,
} from "@gt/contracts";
import { TUNINGS, positions } from "@gt/fretboard";
import { validate } from "@gt/score";
import { fcParams } from "@gt/testkit";
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { exercise, patternGroups, pickSequence } from "../../src/exercises/index.js";

const A: NoteName = { letter: "A", accidental: 0 };
const C: NoteName = { letter: "C", accidental: 0 };
const standard: Instrument = { tuning: [...TUNINGS.standard.tuning], capo: 0, frets: 24 };

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a value");
  return value;
}

function lens(over: Partial<Lens>): Lens {
  return {
    key: { tonic: A, mode: "aeolian" },
    degreesRelativeTo: "key",
    labels: "degree",
    colorBy: "role",
    ghosts: false,
    ...over,
  };
}

const aMinorBox1: Lens = lens({ scale: "minor-pentatonic", position: { system: "box", id: "box-1" } });
const cMajor3nps1: Lens = lens({
  key: { tonic: C, mode: "ionian" },
  scale: "ionian",
  position: { system: "3nps", id: "3nps-1" },
});

function input(over: Partial<ExerciseInput> = {}): ExerciseInput {
  return {
    lens: aMinorBox1,
    instrument: standard,
    pattern: "straight",
    rhythm: "eighths",
    direction: "up-down",
    accent: "none",
    picking: "alternate",
    legato: false,
    bpm: 80,
    ...over,
  };
}

function build(over: Partial<ExerciseInput> = {}): Score {
  const res = exercise(input(over));
  if (!res.ok) throw new Error(`exercise failed: ${res.reason}`);
  return res.value;
}

interface Played {
  /** Absolute tick from the start of the piece. */
  abs: number;
  /** Duration with tied continuations added. */
  dur: number;
  beat: Beat;
  string: number;
  fret: number;
  midi: number;
  accent: number;
}

function barLength(ts: TimeSignature): number {
  return (ts[0] * 3840) / ts[1];
}

/** Sounded notes in order; tied continuations extend the previous entry. */
function played(score: Score): Played[] {
  const len = barLength(must(score.masterBars[0]).timeSig);
  const out: Played[] = [];
  must(score.tracks[0]).bars.forEach((bar, b) => {
    for (const beat of must(bar.voices[0])) {
      const note = beat.notes[0];
      if (note === undefined) continue;
      const last = out[out.length - 1];
      if (note.tieFrom !== undefined && last !== undefined) {
        last.dur += beat.duration;
        continue;
      }
      out.push({
        abs: b * len + beat.tick,
        dur: beat.duration,
        beat,
        string: note.string,
        fret: note.fret,
        midi: note.midi,
        accent: note.accent,
      });
    }
  });
  return out;
}

const pcOf = (midi: number): number => midi % 12;

/** Box 1 of A minor pentatonic in standard tuning, low to high. */
function box1Pitches(): number[] {
  const res = positions(standard, A, "minor-pentatonic", "box");
  if (!res.ok) throw new Error("positions failed");
  return must(res.value[0])
    .notes.map((n) => must(standard.tuning[n.string - 1]) + n.fret)
    .sort((a, b) => a - b);
}

describe("exercises", () => {
  it("EX-1 groups of 3 over an 8-note list yields index groups 0-1-2, 1-2-3, 2-3-4 and so on", () => {
    const notes = Array.from({ length: 8 }, (_, i) => ({ string: 1, midi: 60 + i }));
    expect(patternGroups("groups-of-3", notes)).toEqual([
      [0, 1, 2],
      [1, 2, 3],
      [2, 3, 4],
      [3, 4, 5],
      [4, 5, 6],
      [5, 6, 7],
    ]);
  });

  it("EX-1 groups of 3 in an exercise play the box notes in those index groups", () => {
    const ordered = box1Pitches();
    const score = build({ pattern: "groups-of-3", direction: "up" });
    const got = played(score)
      .slice(0, 9)
      .map((p) => p.midi);
    const idx = [0, 1, 2, 1, 2, 3, 2, 3, 4];
    expect(got).toEqual(idx.map((i) => must(ordered[i])));
  });

  it("EX-2 A minor pentatonic box 1, straight, up and down, eighths: 23 notes ending on the root held to the end of bar 3", () => {
    const score = build();
    const notes = played(score);
    expect(notes).toHaveLength(23);
    const ordered = box1Pitches();
    expect(ordered).toHaveLength(12);
    expect(notes.slice(0, 12).map((n) => n.midi)).toEqual(ordered);
    expect(notes.slice(12).map((n) => n.midi)).toEqual(ordered.slice(0, 11).reverse());
    for (const n of notes.slice(0, 22)) expect(n.dur).toBe(480);
    const last = must(notes[22]);
    expect(last.string).toBe(6);
    expect(last.fret).toBe(5);
    expect(last.abs).toBe(22 * 480);
    expect(last.abs + last.dur).toBe(3 * 3840);
    expect(score.tracks[0]?.bars).toHaveLength(3);
  });

  it("EX-3 the last event is the root and ends on a bar line", () => {
    const patterns: ExercisePattern[] = [
      "straight",
      "double-pick",
      "groups-of-3",
      "groups-of-4",
      "thirds",
      "string-skip",
      "one-per-string",
      "spider",
    ];
    const directions: ExerciseDirection[] = ["up", "down", "up-down"];
    const rhythms: ExerciseRhythm[] = ["eighths", "triplets", "sixteenths", "quintuplets", "sextuplets"];
    for (const pattern of patterns) {
      for (const direction of directions) {
        for (const rhythm of rhythms) {
          const score = build({ pattern, direction, rhythm });
          const last = must(played(score).at(-1));
          expect(pcOf(last.midi), `${pattern} ${direction} ${rhythm}`).toBe(9);
          expect((last.abs + last.dur) % 3840, `${pattern} ${direction} ${rhythm}`).toBe(0);
        }
      }
    }
  });

  it("EX-3 a sequence that does not end on a root gets the nearest root appended", () => {
    const notes = played(build({ direction: "up" }));
    // Top of box 1 is C5 (string 1 fret 8); the nearest A in the box is A4 (string 1 fret 5).
    expect(notes).toHaveLength(13);
    expect(must(notes[11]).midi).toBe(72);
    const last = must(notes[12]);
    expect([last.string, last.fret]).toEqual([1, 5]);
  });

  it("EX-4 alternate picking starts down and alternates strictly", () => {
    const score = build({ rhythm: "triplets" });
    const picks = played(score).map((p) => p.beat.pick);
    picks.forEach((p, i) => expect(p).toBe(i % 2 === 0 ? "down" : "up"));
  });

  it("EX-4 double pick repeats each note and keeps alternating", () => {
    const score = build({ pattern: "double-pick", direction: "up" });
    const notes = played(score);
    for (let i = 0; i < 24; i += 2) {
      expect(must(notes[i]).midi).toBe(must(notes[i + 1]).midi);
    }
    expect(must(notes[2]).midi).toBeGreaterThan(must(notes[0]).midi);
    notes.forEach((p, i) => expect(p.beat.pick).toBe(i % 2 === 0 ? "down" : "up"));
  });

  it("EX-4 pickSequence: alternate honours start, economy sweeps on string changes", () => {
    const same = [1, 1, 1, 1].map((string) => ({ string }));
    expect(pickSequence(same, { picking: "alternate" })).toEqual(["down", "up", "down", "up"]);
    expect(pickSequence(same, { picking: "alternate", start: "up" })).toEqual(["up", "down", "up", "down"]);
    expect(pickSequence([], { picking: "alternate" })).toEqual([]);
    // One note per string, rising in pitch (string numbers falling): every stroke is a down sweep.
    const sweep = [6, 5, 4, 3].map((string) => ({ string }));
    expect(pickSequence(sweep, { picking: "economy" })).toEqual(["down", "down", "down", "down"]);
    // Falling in pitch: up sweep.
    const back = [3, 4, 5, 6].map((string) => ({ string }));
    expect(pickSequence(back, { picking: "economy", start: "up" })).toEqual(["up", "up", "up", "up"]);
    // Same string alternates; a change toward the high strings is a down stroke.
    const mixed = [6, 5, 5, 4].map((string) => ({ string }));
    expect(pickSequence(mixed, { picking: "economy" })).toEqual(["down", "down", "up", "down"]);
  });

  it("EX-5 accent beat marks exactly the notes on beats", () => {
    const rhythms: ExerciseRhythm[] = ["eighths", "triplets", "sixteenths", "quintuplets", "sextuplets"];
    for (const rhythm of rhythms) {
      const notes = played(build({ accent: "beat", rhythm }));
      for (const n of notes) {
        expect(n.accent > 0, `${rhythm} tick ${n.abs}`).toBe(n.abs % 960 === 0);
      }
      expect(notes.filter((n) => n.accent > 0).length).toBeGreaterThan(0);
    }
  });

  it("EX-5 other accent rules mark the notes they name", () => {
    const none = played(build({ accent: "none" }));
    expect(none.every((n) => n.accent === 0)).toBe(true);

    const back = played(build({ accent: "backbeat" }));
    for (const n of back) expect(n.accent > 0).toBe(n.abs % 3840 === 960 || n.abs % 3840 === 2880);

    const groups = played(build({ pattern: "groups-of-3", direction: "up", accent: "group-start" }));
    groups.slice(0, 18).forEach((n, i) => expect(n.accent > 0, `note ${i}`).toBe(i % 3 === 0));

    const strings = played(build({ direction: "up", accent: "string-change" }));
    strings.forEach((n, i) => {
      const prev = strings[i - 1];
      expect(n.accent > 0, `note ${i}`).toBe(prev !== undefined && prev.string !== n.string);
    });

    // A minor chord tones: A, C, E.
    const chord = played(build({ direction: "up", accent: "chord-tones" }));
    for (const n of chord) expect(n.accent > 0).toBe([9, 0, 4].includes(pcOf(n.midi)));
  });

  it("EX-6 triplets place three notes per beat at 320-tick spacing", () => {
    const notes = played(build({ rhythm: "triplets" }));
    notes.slice(0, 22).forEach((n, i) => expect(n.abs).toBe(i * 320));
    for (let beat = 0; beat < 7; beat++) {
      expect(notes.filter((n) => n.abs >= beat * 960 && n.abs < (beat + 1) * 960)).toHaveLength(3);
    }
  });

  it("EX-6 other rhythms use 960, 480, 240, 192 and 160 tick spacing", () => {
    const spacing: [ExerciseRhythm, number][] = [
      ["quarters", 960],
      ["eighths", 480],
      ["sixteenths", 240],
      ["quintuplets", 192],
      ["sextuplets", 160],
    ];
    for (const [rhythm, ticks] of spacing) {
      const notes = played(build({ rhythm }));
      notes.slice(0, 22).forEach((n, i) => expect(n.abs, rhythm).toBe(i * ticks));
    }
  });

  it("EX-6 from root to root leaves out what lies under the lowest root and over the highest", () => {
    const midis = played(build({ lens: cMajor3nps1, rootToRoot: true })).map((n) => n.midi);
    expect(Math.min(...midis) % 12).toBe(0);
    expect(Math.max(...midis) % 12).toBe(0);
    expect(midis[0]).toBe(Math.min(...midis));
  });

  it("EX-7 every generated score passes validate (property over random inputs)", () => {
    const tonics: NoteName[] = [
      { letter: "C", accidental: 0 },
      { letter: "D", accidental: 0 },
      { letter: "E", accidental: -1 },
      { letter: "F", accidental: 1 },
      { letter: "G", accidental: 0 },
      { letter: "A", accidental: 0 },
      { letter: "B", accidental: -1 },
    ];
    const caged = fc.constantFrom("C", "A", "G", "E", "D");
    const lensArb: fc.Arbitrary<Lens> = fc.oneof(
      fc
        .record({
          tonic: fc.constantFrom(...tonics),
          scale: fc.constantFrom<ScaleId>("minor-pentatonic", "major-pentatonic"),
          pos: fc.oneof(
            fc.integer({ min: 1, max: 5 }).map((k): LensPosition => ({ system: "box", id: `box-${k}` })),
            caged.map((id): LensPosition => ({ system: "caged", id })),
          ),
        })
        .map((r) => lens({ key: { tonic: r.tonic, mode: "aeolian" }, scale: r.scale, position: r.pos })),
      fc
        .record({
          tonic: fc.constantFrom(...tonics),
          scale: fc.constantFrom<ScaleId>("ionian", "aeolian", "dorian", "mixolydian", "lydian"),
          pos: fc.oneof(
            fc.integer({ min: 1, max: 7 }).map((k): LensPosition => ({ system: "3nps", id: `3nps-${k}` })),
            caged.map((id): LensPosition => ({ system: "caged", id })),
          ),
        })
        .map((r) => lens({ key: { tonic: r.tonic, mode: "ionian" }, scale: r.scale, position: r.pos })),
      fc
        .record({
          tonic: fc.constantFrom(...tonics),
          quality: fc.constantFrom<ArpeggioQualityId>("maj", "m", "maj7", "m7", "7", "dim", "aug", "m7b5", "dim7"),
          id: caged,
        })
        .map((r) =>
          lens({
            key: { tonic: r.tonic, mode: "ionian" },
            chord: { root: r.tonic, quality: r.quality },
            position: { system: "caged", id: r.id },
          }),
        ),
      fc
        .record({
          tonic: fc.constantFrom(...tonics),
          lo: fc.integer({ min: 0, max: 14 }),
          width: fc.integer({ min: 2, max: 9 }),
        })
        .map((r) =>
          lens({
            key: { tonic: r.tonic, mode: "ionian" },
            scale: "ionian",
            position: { system: "window", loFret: r.lo, hiFret: r.lo + r.width },
          }),
        ),
    );
    const tuningIds: TuningId[] = ["standard", "drop-d", "seven-string-standard", "dadgad", "half-step-down"];
    const instrumentArb: fc.Arbitrary<Instrument> = fc
      .record({
        id: fc.constantFrom(...tuningIds),
        capo: fc.integer({ min: 0, max: 3 }),
        frets: fc.integer({ min: 12, max: 24 }),
      })
      .map((r) => ({ tuning: [...TUNINGS[r.id].tuning], capo: r.capo, frets: r.frets }));
    const patterns: ExercisePattern[] = [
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
    ];
    const rhythms: ExerciseRhythm[] = ["eighths", "triplets", "sixteenths", "quintuplets", "sextuplets"];
    const directions: ExerciseDirection[] = ["up", "down", "up-down"];
    const accents: AccentRule[] = ["beat", "group-start", "string-change", "backbeat", "chord-tones", "none"];
    const pickings: PickingStyle[] = ["alternate", "economy"];
    const sigs: TimeSignature[] = [
      [4, 4],
      [3, 4],
      [6, 8],
      [5, 8],
      [2, 4],
      [12, 8],
    ];
    const inputArb: fc.Arbitrary<ExerciseInput> = fc.record({
      lens: lensArb,
      instrument: instrumentArb,
      pattern: fc.constantFrom(...patterns),
      rhythm: fc.constantFrom(...rhythms),
      direction: fc.constantFrom(...directions),
      accent: fc.constantFrom(...accents),
      picking: fc.constantFrom(...pickings),
      legato: fc.boolean(),
      bpm: fc.integer({ min: 40, max: 240 }),
      timeSig: fc.constantFrom(...sigs),
    });
    fc.assert(
      fc.property(inputArb, (inp) => {
        const res = exercise(inp);
        if (!res.ok) {
          expect(["empty-lens", "unsupported-pattern"]).toContain(res.reason);
          return;
        }
        expect(validate(res.value)).toEqual([]);
        const last = must(played(res.value).at(-1));
        expect((last.abs + last.dur) % barLength(inp.timeSig ?? [4, 4])).toBe(0);
      }),
      fcParams,
    );
  });

  it("EX-8 in thirds on C major from C yields C E, D F, E G as scale-degree pairs", () => {
    const score = build({ lens: cMajor3nps1, pattern: "thirds", direction: "up" });
    const pcs = played(score)
      .slice(0, 6)
      .map((p) => pcOf(p.midi));
    expect(pcs).toEqual([0, 4, 2, 5, 4, 7]);
    const degreeOf: Record<number, number> = { 0: 1, 2: 2, 4: 3, 5: 4, 7: 5, 9: 6, 11: 7 };
    const degrees = pcs.map((p) => must(degreeOf[p]));
    expect([degrees.slice(0, 2), degrees.slice(2, 4), degrees.slice(4, 6)]).toEqual([
      [1, 3],
      [2, 4],
      [3, 5],
    ]);
  });

  it("legato marks ascending same-string pairs as hammer-ons and descending as pull-offs", () => {
    const up = played(build({ direction: "up", legato: true }));
    // Box 1 has two notes per string: the lower of each pair hammers on to the upper.
    expect(up[0]?.beat.notes[0]?.link).toBe("hammer");
    expect(up[1]?.beat.notes[0]?.link).toBeUndefined();
    const down = played(build({ direction: "down", legato: true }));
    // Falling, the upper note of each pair pulls off to the lower one.
    expect(down[0]?.beat.notes[0]?.link).toBe("pull");
    expect(down[1]?.beat.notes[0]?.link).toBeUndefined();
    const off = played(build({ direction: "up", legato: false }));
    expect(off.every((n) => n.beat.notes[0]?.link === undefined)).toBe(true);
  });

  it("an empty lens fails with empty-lens", () => {
    const res = exercise(
      input({ lens: lens({ scale: "minor-pentatonic", position: { system: "box", id: "box-9" } }) }),
    );
    expect(res).toMatchObject({ ok: false, reason: "empty-lens" });
  });

  describe("one test per pattern", () => {
    const all: ExercisePattern[] = [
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
    ];
    for (const pattern of all) {
      it(`pattern ${pattern} produces a non-empty valid score`, () => {
        for (const l of [aMinorBox1, cMajor3nps1]) {
          const score = build({ lens: l, pattern });
          expect(played(score).length).toBeGreaterThan(0);
          expect(validate(score)).toEqual([]);
        }
      });
    }

    it("pattern one-per-string plays one note per string on an arpeggio", () => {
      const arp = lens({
        key: { tonic: A, mode: "aeolian" },
        chord: { root: A, quality: "m7" },
        position: { system: "caged", id: "E" },
      });
      const score = build({ lens: arp, pattern: "one-per-string", direction: "up", picking: "economy" });
      expect(validate(score)).toEqual([]);
      const strings = played(score)
        .slice(0, -1)
        .map((p) => p.string);
      expect(new Set(strings).size).toBe(strings.length);
    });
  });
});

describe("shapes along the neck", () => {
  const at = (score: Score): string[] => played(score).map((p) => `${p.string}:${p.fret}`);

  it("runs up through the four blues boxes in order, and back down", () => {
    const all = lens({ scale: "minor-pentatonic", position: { system: "blues", id: "blues-all" } });
    const boxes = positions(standard, 9, "minor-pentatonic", "blues");
    if (!boxes.ok) throw new Error("no boxes");
    const want = boxes.value.slice(0, 4).flatMap((p) => p.notes.map((n) => `${n.string}:${n.fret}`));
    expect(at(build({ lens: all, direction: "up" })).slice(0, want.length)).toEqual(want);
    expect(at(build({ lens: all })).slice(0, 2 * want.length - 1)).toEqual([...want, ...want.slice(0, -1).reverse()]);
  });

  it("slides where a diagonal moves the hand, up and down, and nowhere without the option", () => {
    const diagonal = lens({ scale: "minor-pentatonic", position: { system: "diagonal", id: "diagonal-1" } });
    const links = (score: Score): string[] =>
      score.tracks.flatMap((t) => t.bars.flatMap((b) => b.voices.flatMap((v) => v.flatMap((x) => x.notes.flatMap((n) => (n.link === undefined ? [] : [`${n.string}:${n.fret} ${n.link}`]))))));
    const up = ["5:5 slideLegato", "3:7 slideLegato", "1:10 slideLegato"];
    expect(links(build({ lens: diagonal, direction: "up", slides: true }))).toEqual(up);
    expect(links(build({ lens: diagonal, slides: true }))).toEqual([...up, "1:12 slideLegato", "3:9 slideLegato", "5:7 slideLegato"]);
    expect(links(build({ lens: diagonal }))).toEqual([]);
  });
});
