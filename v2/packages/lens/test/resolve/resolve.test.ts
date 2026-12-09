import { describe, expect, test } from "vitest";
import * as fc from "fast-check";
import type { ContextMarker, Lens, LensFailure } from "@gt/contracts";
import { makeInstrument, TUNINGS } from "@gt/fretboard";
import { SCALES, pc, scalePcs } from "@gt/theory";
import { fcParams } from "@gt/testkit";
import { intersect, lensFromExerciseInput, resolveLens } from "../../src/resolve/index.js";
import { chordLens, key, lens, note, pcOf, std } from "./helpers.js";

const inst = std();
const A_MINOR = key("A", "aeolian");

function resolved(l: Lens): ContextMarker[] {
  const r = resolveLens(inst, l);
  if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
  return r.value;
}

const aMinPentBox1 = lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "box", id: "box-1" } });

describe("resolveLens", () => {
  test("LE-1 A minor pentatonic box 1: 12 markers, roots at string 6 fret 5, string 4 fret 7, string 1 fret 5", () => {
    const markers = resolved(aMinPentBox1);
    expect(markers).toHaveLength(12);
    const roots = markers.filter((m) => m.role === "root").map((m) => `${m.string}:${m.fret}`);
    expect(roots.sort()).toEqual(["1:5", "4:7", "6:5"]);
    for (const m of markers) {
      expect(m.tier).toBe("current");
      expect(m.inOverlay).toBeUndefined();
      expect(m.shape).toBe("E");
    }
    const root = markers.find((m) => m.string === 6 && m.fret === 5);
    expect(root?.labels).toEqual({ degree: "1", note: "A" });
    const minorThird = markers.find((m) => m.string === 6 && m.fret === 8);
    expect(minorThird?.labels).toEqual({ degree: "b3", note: "C" });
  });

  test("position.octave shifts the pattern by 12 frets per octave; octave 0 is unchanged", () => {
    const base = resolved(aMinPentBox1);
    const at = (octave: number | undefined) =>
      resolved(
        lens(A_MINOR, {
          scale: "minor-pentatonic",
          position: { system: "box", id: "box-1", ...(octave === undefined ? {} : { octave }) },
        }),
      );
    expect(at(0)).toEqual(base);
    expect(at(undefined)).toEqual(base);
    const up = at(1);
    expect(up.map((m) => [m.string, m.fret])).toEqual(base.map((m) => [m.string, m.fret + 12]));
    expect(up.map((m) => m.labels)).toEqual(base.map((m) => m.labels));
    expect(up.every((m) => m.shape === "E")).toBe(true);
  });

  test("markers an octave shift moves outside 0 to the last fret are dropped", () => {
    const at = (octave: number) =>
      resolved(
        lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "box", id: "box-1", octave } }),
      );
    // Box 1 spans frets 5 to 8: two octaves up is 29 to 32, past fret 24; one down is below the nut.
    expect(at(2)).toEqual([]);
    expect(at(-1)).toEqual([]);
    const high = resolved(
      lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "box", id: "box-5", octave: 1 } }),
    );
    expect(high.length).toBeGreaterThan(0);
    expect(high.every((m) => m.fret >= 0 && m.fret <= 24)).toBe(true);
  });

  test("LE-1 order is deterministic: string 6 to string 1, then fret", () => {
    const markers = resolved(aMinPentBox1);
    const order = markers.map((m) => [m.string, m.fret]);
    expect(order).toEqual([
      [6, 5],
      [6, 8],
      [5, 5],
      [5, 7],
      [4, 5],
      [4, 7],
      [3, 5],
      [3, 7],
      [2, 5],
      [2, 8],
      [1, 5],
      [1, 8],
    ]);
    expect(resolved(aMinPentBox1)).toEqual(markers);
  });

  test("LE-2 overlaying Am7 on A minor pentatonic box 1 tags A, C, E, G as both and D as a only", () => {
    const am7 = chordLens(A_MINOR, "A", "m7");
    const markers = resolved(intersect(aMinPentBox1, am7));
    expect(markers).toHaveLength(12);
    for (const m of markers) {
      const name = m.labels.note;
      if (name === "D") expect(m.inOverlay).toBe("a");
      else {
        expect(["A", "C", "E", "G"]).toContain(name);
        expect(m.inOverlay).toBe("both");
      }
    }
    expect(markers.some((m) => m.labels.note === "D")).toBe(true);
    expect(markers.filter((m) => m.role === "outside")).toEqual([]);
    const roots = markers.filter((m) => m.role === "root");
    expect(roots.map((m) => m.labels.note)).toEqual(["A", "A", "A"]);
    const c = markers.find((m) => m.labels.note === "C");
    expect(c?.role).toBe("chordTone");
    expect(c?.labels.chordDegree).toBe("b3");
    expect(markers.find((m) => m.labels.note === "D")?.role).toBe("scaleTone");
  });

  test("LE-3 C major triad over C minor pentatonic tags E as outside", () => {
    const cMinor = key("C", "aeolian");
    const base = lens(cMinor, { scale: "minor-pentatonic" });
    const markers = resolved(intersect(base, chordLens(cMinor, "C", "maj")));
    const e = markers.filter((m) => pcOf(inst, m) === 4);
    expect(e.length).toBeGreaterThan(0);
    for (const m of e) {
      expect(m.role).toBe("outside");
      expect(m.inOverlay).toBe("b");
    }
    for (const m of markers.filter((x) => pcOf(inst, x) === 7)) {
      expect(m.role).toBe("chordTone");
      expect(m.inOverlay).toBe("both");
    }
    for (const m of markers.filter((x) => pcOf(inst, x) === 0)) expect(m.role).toBe("root");
    for (const m of markers.filter((x) => pcOf(inst, x) === 3)) expect(m.inOverlay).toBe("a");
    expect(markers.filter((m) => m.role === "outside").every((m) => pcOf(inst, m) === 4)).toBe(true);
  });

  test("LE-4 degreesRelativeTo chord relabels E as 1 over an E7 chord in the key of B minor", () => {
    const bMinor = key("B", "aeolian");
    const e7 = chordLens(bMinor, "E", "7", { degreesRelativeTo: "chord" });
    const markers = resolved(e7);
    const es = markers.filter((m) => pcOf(inst, m) === 4);
    expect(es.length).toBeGreaterThan(0);
    for (const m of es) {
      expect(m.labels.degree).toBe("1");
      expect(m.labels.chordDegree).toBe("1");
      expect(m.labels.note).toBe("E");
      expect(m.role).toBe("root");
    }
    expect(new Set(markers.map((m) => pcOf(inst, m)))).toEqual(new Set([4, 8, 11, 2]));
    expect(markers.find((m) => pcOf(inst, m) === 2)?.labels.degree).toBe("b7");
    const keyRelative = resolved({ ...e7, degreesRelativeTo: "key" });
    expect(keyRelative.find((m) => pcOf(inst, m) === 4)?.labels.degree).toBe("4");
    expect(keyRelative.find((m) => pcOf(inst, m) === 4)?.labels.chordDegree).toBe("1");
  });

  test("LE-7 hidden degrees are removed from the result", () => {
    const hidden = resolved({ ...aMinPentBox1, hiddenDegrees: [0] });
    expect(hidden).toHaveLength(9);
    expect(hidden.some((m) => pcOf(inst, m) === 9)).toBe(false);
    const more = resolved({ ...aMinPentBox1, hiddenDegrees: [0, 7] });
    expect(more.some((m) => pcOf(inst, m) === 4)).toBe(false);
    expect(more).toHaveLength(7);
  });

  test("LE-7 hidden degrees count from the chord root when degrees are chord-relative", () => {
    const e7 = chordLens(key("B", "aeolian"), "E", "7", { degreesRelativeTo: "chord", hiddenDegrees: [0] });
    expect(resolved(e7).some((m) => pcOf(inst, m) === 4)).toBe(false);
  });

  test("LE-7 hiding a degree in the base lens of an overlay leaves the marker to the other lens", () => {
    const am7 = chordLens(A_MINOR, "A", "m7");
    const markers = resolved({ ...intersect(aMinPentBox1, am7), hiddenDegrees: [3] });
    const c = markers.filter((m) => pcOf(inst, m) === 0);
    expect(c.length).toBeGreaterThan(0);
    for (const m of c) expect(m.inOverlay).toBe("b");
  });

  test("a window position keeps the notes inside the fret range", () => {
    const markers = resolved(
      lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "window", loFret: 5, hiFret: 8 } }),
    );
    expect(markers).toHaveLength(12);
    expect(markers.every((m) => m.fret >= 5 && m.fret <= 8 && m.shape === undefined)).toBe(true);
    const open = resolved(lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "window" } }));
    expect(open.some((m) => m.fret === 0)).toBe(true);
  });

  test("no position resolves the whole neck; no scale uses the key's mode", () => {
    const markers = resolved(lens(A_MINOR));
    const pcs = new Set<number>(scalePcs(9, "aeolian"));
    expect(markers.every((m) => pcs.has(pcOf(inst, m)))).toBe(true);
    expect(markers.some((m) => m.fret === 0)).toBe(true);
    expect(markers.some((m) => m.fret === 24)).toBe(true);
  });

  test("an overlay without its own position inherits the base position; one with its own keeps it", () => {
    const am7 = chordLens(A_MINOR, "A", "m7");
    const inherited = resolved(intersect(aMinPentBox1, am7));
    expect(inherited.every((m) => m.fret >= 5 && m.fret <= 8)).toBe(true);
    const own = resolved(
      intersect(aMinPentBox1, { ...am7, position: { system: "window", loFret: 12, hiFret: 15 } }),
    );
    expect(own.some((m) => m.inOverlay === "b" && m.fret >= 12)).toBe(true);
    expect(own.some((m) => m.inOverlay === "a" && m.fret <= 8)).toBe(true);
  });

  test("a scale lens with a chord tags chord tones outside the scale as outside", () => {
    const l = lens(A_MINOR, { scale: "minor-pentatonic", chord: { root: note("A"), quality: "maj7" } });
    const markers = resolved(l);
    const outside = markers.filter((m) => m.role === "outside");
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((m) => [1, 8].includes(pcOf(inst, m)))).toBe(true);
    expect(markers.find((m) => pcOf(inst, m) === 7)?.role).toBe("scaleTone");
  });

  test("overlaying scale b on chord a reads the chord against the other lens's scale", () => {
    const cMinor = key("C", "aeolian");
    const markers = resolved(intersect(chordLens(cMinor, "C", "maj"), lens(cMinor, { scale: "minor-pentatonic" })));
    const e = markers.find((m) => pcOf(inst, m) === 4);
    expect(e?.role).toBe("outside");
    expect(e?.inOverlay).toBe("a");
  });

  test("labels use the lens scale: the blues note is b5, not #4", () => {
    const markers = resolved(
      lens(A_MINOR, { scale: "minor-blues", position: { system: "window", loFret: 5, hiFret: 8 } }),
    );
    expect(markers.find((m) => pcOf(inst, m) === 3)?.labels.degree).toBe("b5");
  });

  test("chord degrees cover altered and extended tones", () => {
    const find = (l: Lens, p: number) => resolved(l).find((x) => pcOf(inst, x) === p);
    expect(find(chordLens(A_MINOR, "A", "maj7"), 8)?.labels.degree).toBe("7");
    expect(find(chordLens(A_MINOR, "A", "maj7"), 8)?.labels.chordDegree).toBe("7");
    expect(find(chordLens(A_MINOR, "A", "aug"), 5)?.labels.chordDegree).toBe("#5");
    expect(find(chordLens(A_MINOR, "A", "7#9"), 0)?.labels.chordDegree).toBe("#9");
    expect(find(chordLens(A_MINOR, "A", "7b9"), 10)?.labels.chordDegree).toBe("b9");
    expect(find(chordLens(A_MINOR, "A", "7#11"), 3)?.labels.chordDegree).toBe("#11");
    expect(find(chordLens(A_MINOR, "A", "13"), 6)?.labels.chordDegree).toBe("13");
    expect(find(chordLens(A_MINOR, "A", "dim7"), 6)?.labels.chordDegree).toBe("bb7");
    expect(find(chordLens(A_MINOR, "A", "9"), 11)?.labels.chordDegree).toBe("9");
    expect(find(chordLens(A_MINOR, "A", "m"), 1)).toBeUndefined();
  });

  test("a scale marker's chord degree is measured from the chord root even off the chord", () => {
    const l = lens(A_MINOR, { scale: "minor-pentatonic", chord: { root: note("A"), quality: "m" } });
    expect(resolved(l).find((m) => pcOf(inst, m) === 7)?.labels.chordDegree).toBe("b7");
  });

  test("note names are spelled by the key (F sharp major has E sharp)", () => {
    const fSharp = key("F", "ionian", 1);
    const markers = resolved(lens(fSharp, { position: { system: "window", loFret: 0, hiFret: 12 } }));
    expect(new Set(markers.map((m) => m.labels.note))).toEqual(
      new Set(["F#", "G#", "A#", "B", "C#", "D#", "E#"]),
    );
    expect(resolved(lens(key("B", "ionian", -1))).some((m) => m.labels.note === "Bb")).toBe(true);
  });

  test("a position the lens does not have is a typed failure", () => {
    const fail = (l: Lens) => {
      const r = resolveLens(inst, l);
      return r.ok ? "ok" : r.reason;
    };
    const pent = { scale: "minor-pentatonic" } as const;
    expect(fail(lens(A_MINOR, { ...pent, position: { system: "box", id: "box-9" } }))).toBe("unknown-position");
    expect(fail(lens(A_MINOR, { ...pent, position: { system: "caged" } }))).toBe("unknown-position");
    expect(fail(lens(A_MINOR, { ...pent, position: { system: "3nps", id: "3nps-1" } }))).toBe("unsupported-system");
    expect(fail(lens(A_MINOR, { position: { system: "box", id: "box-1" } }))).toBe("unsupported-system");
    const overlayBad = intersect(lens(A_MINOR), lens(A_MINOR, { position: { system: "box", id: "box-1" } }));
    expect(fail(overlayBad)).toBe("unsupported-system");
  });

  test("caged and 3nps positions resolve and the shape is carried when there is one", () => {
    const caged = resolved(lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "caged", id: "E" } }));
    expect(caged.length).toBeGreaterThan(0);
    expect(caged.every((m) => m.shape === "E")).toBe(true);
    const nps = resolved(lens(A_MINOR, { position: { system: "3nps", id: "3nps-1" } }));
    expect(nps).toHaveLength(18);
    expect(nps.every((m) => m.shape === undefined)).toBe(true);
  });

  test("inputs are not mutated and results are deeply frozen", () => {
    const l = lens(A_MINOR, {
      scale: "minor-pentatonic",
      position: { system: "box", id: "box-1" },
      hiddenDegrees: [0],
    });
    const before = JSON.stringify(l);
    const r = resolveLens(inst, l);
    expect(JSON.stringify(l)).toBe(before);
    if (!r.ok) throw new Error("expected ok");
    expect(Object.isFrozen(r.value)).toBe(true);
    for (const m of r.value) {
      expect(Object.isFrozen(m)).toBe(true);
      expect(Object.isFrozen(m.labels)).toBe(true);
    }
    expect(() => {
      (r.value[0] as ContextMarker).fret = 99;
    }).toThrow();
  });

  test("works on a 7-string instrument", () => {
    const seven = { tuning: [64, 59, 55, 50, 45, 40, 35], capo: 0, frets: 24 };
    const r = resolveLens(seven, lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "box", id: "box-1" } }));
    expect(r.ok && r.value.length).toBe(14);
  });
});

describe("intersect", () => {
  test("puts b under a as the overlay and caps overlays at one", () => {
    const a = lens(A_MINOR, { scale: "minor-pentatonic" });
    const c = chordLens(A_MINOR, "A", "m7");
    const nested: Lens = { ...lens(A_MINOR, { scale: "dorian" }), overlay: c };
    const out = intersect(a, nested);
    expect(out.overlay?.scale).toBe("dorian");
    expect(out.overlay).not.toHaveProperty("overlay");
    expect(out.scale).toBe("minor-pentatonic");
    expect(a.overlay).toBeUndefined();
    expect(intersect({ ...a, overlay: c }, c).overlay).toEqual(c);
  });
});

describe("lensFromExerciseInput", () => {
  test("returns the input's lens as an independent frozen copy", () => {
    const l = lens(A_MINOR, {
      scale: "minor-pentatonic",
      position: { system: "box", id: "box-1" },
      hiddenDegrees: [0],
    });
    const out = lensFromExerciseInput({
      lens: l,
      instrument: inst,
      pattern: "straight",
      rhythm: "eighths",
      direction: "up",
      accent: "none",
      picking: "alternate",
      legato: false,
      bpm: 80,
    });
    expect(out).toEqual(l);
    expect(out).not.toBe(l);
    expect(out.key).not.toBe(l.key);
    expect(Object.isFrozen(out)).toBe(true);
    expect(Object.isFrozen(out.position)).toBe(true);
    expect(Object.isFrozen(l)).toBe(false);
  });
});

const scaleIds = Object.keys(SCALES) as (keyof typeof SCALES)[];

describe("resolveLens properties", () => {
  const arbCase = fc.record({
    scale: fc.constantFrom(...scaleIds),
    letter: fc.constantFrom("A", "B", "C", "D", "E", "F", "G" as const),
    accidental: fc.constantFrom(-1, 0, 1 as const),
    hidden: fc.uniqueArray(fc.integer({ min: 0, max: 11 }), { maxLength: 6 }),
    kind: fc.constantFrom("none", "window", "positions"),
    n: fc.integer({ min: 1, max: 7 }),
    lo: fc.integer({ min: 0, max: 12 }),
    width: fc.integer({ min: 0, max: 12 }),
  });

  test("every marker is in the scale and hidden degrees never appear", () => {
    fc.assert(
      fc.property(arbCase, (c) => {
        const k = key(c.letter, "ionian", c.accidental);
        const size = SCALES[c.scale].intervals.length;
        let position: Lens["position"];
        if (c.kind === "window") position = { system: "window", loFret: c.lo, hiFret: c.lo + c.width };
        else if (c.kind === "positions" && size === 5) position = { system: "box", id: `box-${(c.n % 5) + 1}` };
        else if (c.kind === "positions" && size === 7) position = { system: "3nps", id: `3nps-${c.n}` };
        const l = lens(k, { scale: c.scale, hiddenDegrees: c.hidden, ...(position === undefined ? {} : { position }) });
        const r = resolveLens(inst, l);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        const tonic = pc(k.tonic);
        const inScale = new Set<number>(scalePcs(tonic, c.scale));
        for (const m of r.value) {
          const p = pcOf(inst, m);
          expect(inScale.has(p)).toBe(true);
          expect(c.hidden).not.toContain((((p - tonic) % 12) + 12) % 12);
          if (position?.system === "window") expect(m.fret >= c.lo && m.fret <= c.lo + c.width).toBe(true);
        }
      }),
      fcParams,
    );
  });

  test("failure reasons stay inside the contract union", () => {
    const reasons: LensFailure[] = ["unknown-position", "unsupported-system"];
    fc.assert(
      fc.property(
        fc.constantFrom("box", "caged", "3nps" as const),
        fc.constantFrom(...scaleIds),
        fc.string(),
        (system, scale, id) => {
          const r = resolveLens(inst, lens(A_MINOR, { scale, position: { system, id } }));
          if (!r.ok) expect(reasons).toContain(r.reason);
        },
      ),
      { ...fcParams, numRuns: 200 },
    );
  });

  const BAD_KEYS = ["constructor", "__proto__", "toString", "nonsense"];

  test("a scale, key mode or chord quality that is not an own table key is unsupported-system, never a throw", () => {
    for (const bad of BAD_KEYS) {
      const asAny = bad as never;
      expect(resolveLens(inst, lens(A_MINOR, { scale: asAny }))).toEqual({ ok: false, reason: "unsupported-system" });
      expect(resolveLens(inst, lens({ ...A_MINOR, mode: asAny }))).toEqual({ ok: false, reason: "unsupported-system" });
      expect(resolveLens(inst, chordLens(A_MINOR, "A", asAny))).toEqual({ ok: false, reason: "unsupported-system" });
      const overlay = { ...lens(A_MINOR), scale: asAny };
      expect(resolveLens(inst, lens(A_MINOR, { overlay }))).toEqual({ ok: false, reason: "unsupported-system" });
    }
  });

  test("a non-finite octave, loFret or hiFret is unknown-position, never silent", () => {
    for (const bad of [Number.NaN, Infinity, -Infinity]) {
      const box = lens(A_MINOR, { scale: "minor-pentatonic", position: { system: "box", id: "box-1", octave: bad } });
      expect(resolveLens(inst, box)).toEqual({ ok: false, reason: "unknown-position" });
      const lo = lens(A_MINOR, { position: { system: "window", id: "w", loFret: bad } });
      expect(resolveLens(inst, lo)).toEqual({ ok: false, reason: "unknown-position" });
      const hi = lens(A_MINOR, { position: { system: "window", id: "w", hiFret: bad } });
      expect(resolveLens(inst, hi)).toEqual({ ok: false, reason: "unknown-position" });
    }
  });

  test("7-string: a box position resolves with markers on string 7 and roots on A", () => {
    const seven = makeInstrument(TUNINGS["seven-string-standard"].tuning, 0, 24);
    if (!seven.ok) throw new Error("7-string instrument failed");
    const r = resolveLens(seven.value, aMinPentBox1);
    if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
    const low = r.value.filter((m) => m.string === 7);
    expect(low.length).toBeGreaterThan(0);
    expect(r.value.every((m) => m.string >= 1 && m.string <= 7)).toBe(true);
    const roots = r.value.filter((m) => m.role === "root");
    expect(roots.length).toBeGreaterThan(0);
    for (const m of roots) expect(pcOf(seven.value, m)).toBe(pc(note("A")));
    for (const m of r.value) expect(scalePcs(pc(note("A")), "minor-pentatonic")).toContain(pcOf(seven.value, m));
  });

  test("4-string bass: a scale with no position resolves only strings 1 to 4", () => {
    const bass = makeInstrument(TUNINGS["bass-four-standard"].tuning, 0, 24);
    if (!bass.ok) throw new Error("bass instrument failed");
    const r = resolveLens(bass.value, lens(A_MINOR, { scale: "minor-pentatonic" }));
    if (!r.ok) throw new Error(`resolveLens failed: ${r.reason}`);
    expect(r.value.length).toBeGreaterThan(0);
    expect(new Set(r.value.map((m) => m.string))).toEqual(new Set([1, 2, 3, 4]));
    for (const m of r.value) expect(pcOf(bass.value, m)).not.toBeNaN();
  });
});
