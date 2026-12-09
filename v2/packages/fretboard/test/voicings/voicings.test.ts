import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import { fcParams } from "@gt/testkit";
import { CHORDS, chordPcs, parseChord, pc } from "@gt/theory";
import type { ChordQualityId, ChordSymbol, Instrument, NoteName, TuningId, Voicing } from "@gt/contracts";
import { TUNINGS, makeInstrument, noteAt } from "../../src/instrument/index.js";
import { describeVoicing, voicings } from "../../src/voicings/index.js";
import { fromShape, voicingOf } from "./shape.js";

function build(id: TuningId, capo = 0, frets = 24): Instrument {
  const r = makeInstrument(TUNINGS[id].tuning, capo, frets);
  if (!r.ok) throw new Error(`makeInstrument failed: ${r.reason}`);
  return r.value;
}

function chord(text: string): ChordSymbol {
  const r = parseChord(text);
  if (!r.ok) throw new Error(`parseChord failed: ${r.reason}`);
  return r.value;
}

function found(inst: Instrument, text: string): Voicing[] {
  const r = voicings(inst, chord(text));
  if (!r.ok) throw new Error(`voicings(${text}) failed: ${r.reason}`);
  return r.value;
}

function midi(inst: Instrument, string: number, fret: number): number {
  const r = noteAt(inst, string, fret);
  if (!r.ok) throw new Error(r.reason);
  return r.value;
}

/** Sounded notes of a voicing as {string, midi}. */
function sounded(inst: Instrument, v: Voicing): { string: number; midi: number }[] {
  const out: { string: number; midi: number }[] = [];
  v.frets.forEach((f, i) => {
    if (f !== null) out.push({ string: i + 1, midi: midi(inst, i + 1, f) });
  });
  return out;
}

const STD = build("standard");

const ROOTS: NoteName[] = [
  { letter: "C", accidental: 0 },
  { letter: "D", accidental: -1 },
  { letter: "D", accidental: 0 },
  { letter: "E", accidental: -1 },
  { letter: "E", accidental: 0 },
  { letter: "F", accidental: 0 },
  { letter: "F", accidental: 1 },
  { letter: "G", accidental: 0 },
  { letter: "A", accidental: -1 },
  { letter: "A", accidental: 0 },
  { letter: "B", accidental: -1 },
  { letter: "B", accidental: 0 },
];
const QUALITIES = Object.keys(CHORDS) as ChordQualityId[];
const INSTRUMENTS: { id: TuningId; capo: number }[] = [
  { id: "standard", capo: 0 },
  { id: "standard", capo: 3 },
  { id: "drop-d", capo: 0 },
  { id: "dadgad", capo: 0 },
  { id: "open-g", capo: 0 },
  { id: "seven-string-standard", capo: 0 },
];

/**
 * Required tones, written from the spec independently of the implementation:
 * every chord interval except the quality's droppable ones, plus a slash bass.
 */
function requiredPcs(symbol: ChordSymbol): number[] {
  const def = CHORDS[symbol.quality];
  const root = pc(symbol.root);
  const req = def.intervals.filter((i) => !(def.optional ?? []).includes(i)).map((i) => (root + i) % 12);
  if (symbol.bass !== undefined) req.push(pc(symbol.bass));
  return [...new Set(req)];
}

/** Fret window a hand covers: 4 frets, 5 when the lowest fretted note is above fret 12. */
function allowedSpan(inst: Instrument, lowestFret: number): number {
  return inst.capo + lowestFret > 12 ? 5 : 4;
}

describe("voicings", () => {
  test("NK-VO-1 C major in standard tuning includes x32010 first and x35553 and 8-10-10-9-8-8", () => {
    const vs = found(STD, "C");
    expect(vs[0]?.frets).toEqual(fromShape("x32010"));
    const frets = vs.map((v) => v.frets);
    expect(frets).toContainEqual(fromShape("x35553"));
    expect(frets).toContainEqual(fromShape("8-10-10-9-8-8"));
  });

  test("NK-VO-2 C7 includes x32310; Cmaj7 x32000; Cm x35543; Cdim x3454x; Csus4 x33011", () => {
    const cases: [string, string][] = [
      ["C7", "x32310"],
      ["Cmaj7", "x32000"],
      ["Cm", "x35543"],
      ["Cdim", "x3454x"],
      ["Csus4", "x33011"],
    ];
    for (const [text, shape] of cases) {
      expect(
        found(STD, text).map((v) => v.frets),
        text,
      ).toContainEqual(fromShape(shape));
    }
  });

  test("NK-VO-3 every voicing's pitch classes are a subset of the chord's and include all required tones (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...QUALITIES),
        fc.constantFrom(...ROOTS),
        fc.constantFrom(...INSTRUMENTS),
        (quality, root, which) => {
          const inst = build(which.id, which.capo);
          const symbol: ChordSymbol = { root, quality };
          const r = voicings(inst, symbol);
          if (which.id === "standard") expect(r.ok).toBe(true);
          if (!r.ok) {
            expect(["too-many-tones", "no-candidates"]).toContain(r.reason);
            return;
          }
          expect(r.value.length).toBeGreaterThan(0);
          const allowed = new Set(chordPcs(symbol));
          const required = requiredPcs(symbol);
          for (const v of r.value) {
            const notes = sounded(inst, v);
            const pcs = new Set(notes.map((n) => n.midi % 12));
            for (const p of pcs) expect(allowed.has(p as never)).toBe(true);
            for (const p of required) expect(pcs.has(p)).toBe(true);
            const lowest = Math.min(...notes.map((n) => n.midi));
            expect(lowest % 12).toBe(pc(root));
          }
        },
      ),
      fcParams,
    );
  });

  test("NK-VO-4 no voicing needs more than four fingers or spans more than the allowed frets (property)", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...QUALITIES),
        fc.constantFrom(...ROOTS),
        fc.constantFrom(...INSTRUMENTS),
        (quality, root, which) => {
          const inst = build(which.id, which.capo);
          const r = voicings(inst, { root, quality });
          if (!r.ok) return;
          for (const v of r.value) {
            const fretted = v.frets.flatMap((f, i) => (f !== null && f > 0 ? [{ string: i + 1, fret: f }] : []));
            // Finger per string agrees with the fret: muted null, open 0, fretted 1..4.
            v.frets.forEach((f, i) => {
              const finger = v.fingers[i];
              if (f === null) expect(finger).toBeNull();
              else if (f === 0) expect(finger).toBe(0);
              else expect([1, 2, 3, 4]).toContain(finger);
            });
            // At most four fingers; a finger on several strings is a barre at one fret.
            const byFinger = new Map<number, number[]>();
            for (const n of fretted) {
              const finger = v.fingers[n.string - 1] as number;
              byFinger.set(finger, [...(byFinger.get(finger) ?? []), n.fret]);
            }
            expect(byFinger.size).toBeLessThanOrEqual(4);
            for (const frets of byFinger.values()) expect(new Set(frets).size).toBe(1);
            // Span inside the hand window.
            if (fretted.length > 0) {
              const lo = Math.min(...fretted.map((n) => n.fret));
              const hi = Math.max(...fretted.map((n) => n.fret));
              expect(hi - lo + 1).toBeLessThanOrEqual(allowedSpan(inst, lo));
            }
            // No muted string between two sounded strings.
            const soundedIdx = v.frets.flatMap((f, i) => (f === null ? [] : [i]));
            const first = Math.min(...soundedIdx);
            const last = Math.max(...soundedIdx);
            for (let i = first; i <= last; i++) expect(v.frets[i]).not.toBeNull();
            // No open string sounds behind a barre.
            for (const b of v.barres) {
              for (let s = b.fromString; s <= b.toString; s++) {
                const f = v.frets[s - 1];
                expect(f).not.toBeNull();
                expect(f as number).toBeGreaterThanOrEqual(b.fret);
              }
            }
          }
        },
      ),
      fcParams,
    );
  });

  test("NK-VO-5 G/B has B as its lowest sounded note", () => {
    const vs = found(STD, "G/B");
    expect(vs.length).toBeGreaterThan(0);
    for (const v of vs) {
      const lowest = Math.min(...sounded(STD, v).map((n) => n.midi));
      expect(lowest % 12).toBe(11);
    }
  });

  test("NK-VO-6 in DADGAD, D5 returns a voicing using open strings 6, 5, 4", () => {
    const vs = found(build("dadgad"), "D5");
    // Index is string number minus one: strings 6, 5, 4 are indices 5, 4, 3.
    expect(vs.some((v) => v.frets[5] === 0 && v.frets[4] === 0 && v.frets[3] === 0)).toBe(true);
  });

  test("NK-VO-7 a chord with more tones than strings returns the typed failure too-many-tones, not an exception", () => {
    const bass = build("bass-four-standard");
    const r = voicings(bass, chord("C7alt"));
    expect(r).toMatchObject({ ok: false, reason: "too-many-tones" });
  });

  test("NK-VO-8 describeVoicing(x32310, C7) lists the fifth as omitted", () => {
    const d = describeVoicing(voicingOf("x32310"), chord("C7"));
    expect(d.omitted).toContainEqual({ interval: 7, role: "fifth" });
    expect(d.omitted).toHaveLength(1);
    // String 1 first: E (doubling), C (doubling), Bb (seventh), E (third), C (root), muted.
    expect(d.roles).toEqual(["doubling", "doubling", "seventh", "third", "root", null]);
  });
});

describe("describeVoicing malformed quality", () => {
  test.each(["toString", "__proto__", "constructor", "nope"])("quality %s does not throw", (q) => {
    const sym = { root: chord("C").root, quality: q as ChordQualityId };
    const d = describeVoicing(voicingOf("x32010"), sym);
    expect(d.roles).toEqual(["doubling", "doubling", "extension", "extension", "root", null]);
    expect(d.omitted).toEqual([]);
  });
});

describe("WP-16 gate fixes", () => {
  const count = (v: Voicing): number => v.frets.filter((f) => f !== null).length;
  const generated = (inst: Instrument, text: string, maxResults = 50): Voicing[] => {
    const r = voicings(inst, chord(text), { maxResults });
    if (!r.ok) throw new Error(r.reason);
    return r.value.filter((v) => v.source === "generated");
  };

  test("J21 C, G, Em, Dm, G7 have no generated voicing under 4 sounded strings", () => {
    for (const text of ["C", "G", "Em", "Dm", "G7"]) {
      const g = generated(STD, text);
      expect(g.length, text).toBeGreaterThan(0);
      for (const v of g) expect(count(v), `${text} ${v.frets}`).toBeGreaterThanOrEqual(4);
    }
  });

  test("J21 Csus4 and Cdim results have no 3-string voicing", () => {
    for (const text of ["Csus4", "Cdim"]) {
      for (const v of found(STD, text)) expect(count(v), text).toBeGreaterThanOrEqual(4);
    }
  });

  test("J21 G/B top 6 has no 3-string voicing, in particular not x-x-24-24-0-x", () => {
    const vs = found(STD, "G/B");
    expect(vs.map((v) => v.frets)).not.toContainEqual(fromShape("x-x-24-24-0-x"));
    for (const v of vs) expect(count(v)).toBeGreaterThanOrEqual(4);
  });

  test("J21 power chord D5 in DADGAD keeps its 2-3 string voicings (000xxx)", () => {
    const vs = found(build("dadgad"), "D5");
    expect(vs.map((v) => v.frets)).toContainEqual(fromShape("000xxx"));
    const two = generated(STD, "A5").filter((v) => count(v) < 4);
    expect(two.length).toBeGreaterThan(0);
  });

  test("J21 small instruments need the required-tone count; a 4-string bass floor is the required tones, C7alt stays typed too-many-tones", () => {
    const bass = build("bass-four-standard");
    const r = voicings(bass, chord("C7"), { maxResults: 50 });
    expect(r.ok).toBe(true);
    // C7 requires 3 tones on a bass (the fifth is droppable), so 3 sounded strings are fine.
    if (r.ok) for (const v of r.value) expect(count(v)).toBeGreaterThanOrEqual(3);
    expect(voicings(bass, chord("C7alt"))).toMatchObject({ ok: false, reason: "too-many-tones" });
  });

  test("generated voicings with a fret above 15 and an open string rank after all other generated ones", () => {
    const flag = (v: Voicing): boolean => v.frets.some((f) => f !== null && f > 15) && v.frets.includes(0);
    let sawDemoted = false;
    for (const text of ["Am", "E", "G", "D", "A7", "Em7", "Dsus2"]) {
      for (const inst of [STD, build("dadgad"), build("open-g")]) {
        const g = generated(inst, text, 200);
        const firstFlagged = g.findIndex(flag);
        if (firstFlagged >= 0) {
          sawDemoted = true;
          for (const v of g.slice(firstFlagged)) expect(flag(v), `${text} ${v.frets}`).toBe(true);
        }
      }
    }
    expect(sawDemoted).toBe(true);
  });

  test("maxResults and maxCandidates that are NaN, infinite or negative fall back to defaults", () => {
    const base = voicings(STD, chord("C13"));
    expect(base.ok).toBe(true);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -3]) {
      expect(voicings(STD, chord("C13"), { maxResults: bad })).toEqual(base);
      expect(voicings(STD, chord("C13"), { maxCandidates: bad })).toEqual(base);
    }
    expect(voicings(STD, chord("C13"), { maxResults: 2.9 })).toMatchObject({ ok: true });
  });

  test("a malformed quality returns a typed failure, not a TypeError", () => {
    for (const quality of ["__proto__", "constructor", "toString", "nope"]) {
      const symbol = { root: { letter: "C", accidental: 0 }, quality } as unknown as ChordSymbol;
      expect(voicings(STD, symbol)).toMatchObject({ ok: false, reason: "no-candidates" });
    }
  });
});
