import type { CapoChartRow, ChordQualityId, ChordSymbol, Key, NoteName } from "@gt/contracts";
import { parseNote, pc, transposeNote } from "../notes/index.js";
import { toPc } from "./shared.js";

/**
 * Move every chord by a whole number of semitones, keeping its quality and
 * slash bass. Roots and basses are spelled in `key`, the target key (see
 * `transposeNote`).
 *
 * Fractional `semitones` round half away from zero (6.5 gives 7, -6.5 gives
 * -7). Non-finite `semitones` (NaN, Infinity) transposes by 0: the chords come
 * back unchanged in pitch (fresh objects, respelled in `key`). The contract
 * has no failure type for this function, so nothing is rejected.
 * @public
 */
export function transposeProgression(chords: readonly ChordSymbol[], semitones: number, key: Key): ChordSymbol[] {
  const shift = Number.isFinite(semitones) ? Math.sign(semitones) * Math.round(Math.abs(semitones)) : 0;
  return chords.map((chord) => {
    const root = transposeNote(chord.root, shift, key);
    return chord.bass === undefined
      ? { root, quality: chord.quality }
      : { root, quality: chord.quality, bass: transposeNote(chord.bass, shift, key) };
  });
}

/** Shape names by pitch class, as guitarists name open and barre shapes. */
const SHAPE_ROOTS: readonly string[] = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

function shapeRoot(pitchClass: number): NoteName {
  const parsed = parseNote(SHAPE_ROOTS[toPc(pitchClass)] ?? "C");
  return parsed.ok ? parsed.value : { letter: "C", accidental: 0 };
}

const OPEN_SHAPE_TABLE: readonly (readonly [string, ChordQualityId])[] = [
  ["C", "maj"], ["A", "maj"], ["G", "maj"], ["E", "maj"], ["D", "maj"],
  ["A", "m"], ["E", "m"], ["D", "m"],
  ["A", "7"], ["B", "7"], ["C", "7"], ["D", "7"], ["E", "7"], ["G", "7"],
  ["A", "maj7"], ["C", "maj7"], ["D", "maj7"], ["E", "maj7"], ["F", "maj7"],
  ["A", "m7"], ["D", "m7"], ["E", "m7"],
];

/**
 * The open-position chord shapes `capoChart` counts: the open major chords
 * C A G E D; the open minor chords Am Em Dm; the open dominant sevenths A7 B7
 * C7 D7 E7 G7; the open major sevenths Amaj7 Cmaj7 Dmaj7 Emaj7 Fmaj7; and the
 * open minor sevenths Am7 Dm7 Em7. F and Bm are barre shapes and not in the
 * list. A shape matches by root pitch class and quality.
 * @public
 */
export const OPEN_SHAPES: readonly ChordSymbol[] = Object.freeze(
  OPEN_SHAPE_TABLE.map(([root, quality]) =>
    Object.freeze({ root: Object.freeze(shapeRoot(SHAPE_ROOTS.indexOf(root))), quality }),
  ),
);

function isOpenShape(chord: ChordSymbol): boolean {
  const root = pc(chord.root);
  return OPEN_SHAPES.some((o) => o.quality === chord.quality && pc(o.root) === root);
}

const MAX_CAPO = 7;

/**
 * For each capo fret from 0 to `maxFret` (clamped to 0 to 7; default 7, and
 * non-finite input means 7), the shapes that sound as `chords` with the capo
 * there: every root and slash bass moves down by the capo fret, quality kept.
 * Shape roots take guitar names (C# Eb F# Ab Bb). Each row counts its shapes
 * that are in `OPEN_SHAPES` (by root and quality; a slash bass is ignored)
 * and flags `allOpen` when every shape is open. An empty chord list gives
 * rows with no shapes, all open.
 * @public
 */
export function capoChart(chords: readonly ChordSymbol[], maxFret: number = MAX_CAPO): CapoChartRow[] {
  const top = Number.isFinite(maxFret) ? Math.min(MAX_CAPO, Math.max(0, Math.trunc(maxFret))) : MAX_CAPO;
  const rows: CapoChartRow[] = [];
  for (let capo = 0; capo <= top; capo++) {
    const shapes = chords.map((chord): ChordSymbol => {
      const root = shapeRoot(pc(chord.root) - capo);
      return chord.bass === undefined
        ? { root, quality: chord.quality }
        : { root, quality: chord.quality, bass: shapeRoot(pc(chord.bass) - capo) };
    });
    const openCount = shapes.filter(isOpenShape).length;
    rows.push({ capo, shapes, openCount, allOpen: openCount === shapes.length });
  }
  return rows;
}
