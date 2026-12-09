import type {
  ArpeggioFailure,
  ArpeggioNote,
  ArpeggioQualityId,
  ArpeggioShape,
  DegreeLabel,
  Finger,
  Instrument,
  NoteName,
  Result,
  ScaleId,
} from "@gt/contracts";
import { CHORDS, pc } from "@gt/theory";
import { positions } from "../positions/index.js";

const ARPEGGIO_QUALITIES: readonly string[] = ["maj", "m", "maj7", "m7", "7", "dim", "aug", "m7b5", "dim7"];

/** Parent scale whose CAGED windows an arpeggio uses: chosen by the quality's third. */
const PARENT: Readonly<Record<ArpeggioQualityId, ScaleId>> = Object.freeze({
  maj: "ionian",
  maj7: "ionian",
  "7": "ionian",
  aug: "ionian",
  m: "aeolian",
  m7: "aeolian",
  dim: "aeolian",
  m7b5: "aeolian",
  dim7: "aeolian",
});

/** Degree label of a chord tone by its semitones above the root (the nine qualities need only these). */
const DEGREE_BY_INTERVAL: Readonly<Record<number, DegreeLabel>> = Object.freeze({
  0: "1",
  3: "b3",
  4: "3",
  6: "b5",
  7: "5",
  8: "#5",
  9: "bb7",
  10: "b7",
  11: "7",
});

const mod12 = (x: number): number => ((x % 12) + 12) % 12;

function isArpeggioQuality(q: string): q is ArpeggioQualityId {
  return ARPEGGIO_QUALITIES.includes(q);
}

/**
 * Generated arpeggio shapes, one per CAGED window of the root, in ascending
 * fret order from the nut. No shape table is authored.
 *
 * For each CAGED position of `root` (`positions(..., "caged")` on the major
 * scale when the quality has a major third, the minor scale otherwise: major,
 * maj7, 7 and aug take the major parent; m, m7, dim, m7b5 and dim7 the minor
 * one) the window is `loFret` to `hiFret`. The shape holds every chord tone
 * inside the window, at most two per string (the two lowest in pitch if more
 * fit), ordered by pitch, low to high. The shape starts on the lowest root in
 * the window: chord tones sounding below it are dropped, because a CAGED form
 * is the chord shape that grows from its lowest root (D major in the C form
 * starts on string 5 fret 5, not on the F sharp and A below it on string 6).
 *
 * Fingers are one per fret from the window's lowest fret: `fret - lowFret + 1`
 * clamped to 1..4, where `lowFret` is the window's lowest fret but at least 1
 * (so in an open-position window fret 1 is the index finger); an open string
 * is finger 0. `degree` is the tone's label relative to the root (`1`, `b3`,
 * `3`, `b5`, `5`, `#5`, `bb7`, `b7`, `7`).
 *
 * A window with no chord tone yields no shape, so a short neck can return
 * fewer than five shapes. Failure: `unsupported-quality` for a quality outside
 * the nine. The contract's `ArpeggioFailure` has only `unsupported-quality`, so
 * a `positions()` failure (not about the quality) is also reported as that, the
 * only typed failure available. Every returned object is frozen.
 * @public
 */
export function arpeggioShapes(
  inst: Instrument,
  root: NoteName,
  quality: ArpeggioQualityId,
): Result<ArpeggioShape[], ArpeggioFailure> {
  if (!isArpeggioQuality(quality)) return { ok: false, reason: "unsupported-quality" };
  const res = positions(inst, root, PARENT[quality], "caged");
  if (!res.ok) return { ok: false, reason: "unsupported-quality" };
  const rootPc = pc(root);
  const degrees = new Map<number, DegreeLabel>();
  for (const i of CHORDS[quality].intervals) degrees.set(mod12(rootPc + i), DEGREE_BY_INTERVAL[i] as DegreeLabel);
  const out: ArpeggioShape[] = [];
  for (const window of res.value) {
    const base = Math.max(window.loFret, 1);
    const found: { string: number; fret: number; midi: number; degree: DegreeLabel }[] = [];
    for (let s = inst.tuning.length; s >= 1; s--) {
      const open = (inst.tuning[s - 1] as number) + inst.capo;
      const onString: typeof found = [];
      for (let f = window.loFret; f <= window.hiFret; f++) {
        const degree = degrees.get(mod12(open + f));
        if (degree !== undefined) onString.push({ string: s, fret: f, midi: open + f, degree });
      }
      found.push(...onString.slice(0, 2));
    }
    found.sort((a, b) => a.midi - b.midi);
    const start = found.findIndex((n) => n.degree === "1");
    if (start < 0) continue;
    const notes = found.slice(start).map((n): ArpeggioNote => {
      const finger = n.fret === 0 ? 0 : Math.min(4, Math.max(1, n.fret - base + 1));
      return Object.freeze({ string: n.string, fret: n.fret, degree: n.degree, finger: finger as Finger });
    });
    out.push(
      Object.freeze({
        form: window.id as ArpeggioShape["form"],
        root: Object.freeze({ ...root }),
        quality,
        notes: Object.freeze(notes) as ArpeggioNote[],
      }),
    );
  }
  return { ok: true, value: out };
}

/**
 * The notes of a shape in sweep-picking order: up the shape from its lowest
 * note to its highest (one string at a time, in the shape's pitch order), then
 * back down to the lowest, the top note played once. A shape of k notes gives
 * 2k - 1 entries; an empty shape gives an empty list. The result is a new
 * array holding the shape's own (frozen) note objects.
 * @public
 */
export function sweepOrder(shape: ArpeggioShape): ArpeggioNote[] {
  const up = [...shape.notes];
  return [...up, ...up.slice(0, -1).reverse()];
}
