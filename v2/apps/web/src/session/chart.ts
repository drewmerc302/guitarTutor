/** The chord chart of Practice: every chord type of one root with the ways to play it. */

import type { ChordDiagramVM, ChordQualityId, ChordSymbol, Instrument, NoteName } from "@gt/contracts";
import { voicings } from "@gt/fretboard";
import { chordDiagramVM } from "@gt/viewmodels";
import { QUALITIES, chordText, noteText } from "./music";
import type { ChartChord, ChartShape } from "./types";

/** The chords a guitarist learns first: the seven everyday types of the root row come first, in its order (UX-12n). */
const USUAL: readonly ChordQualityId[] = ["maj", "m", "7", "m7", "maj7", "sus4", "dim", "6", "m6", "sus2", "aug"];

/** What follows the note in the chord's name when said: "A minor 7". The rest are said as they are written. */
const SAID: Partial<Record<ChordQualityId, string>> = {
  maj: "major",
  m: "minor",
  m7: "minor 7",
  maj7: "major 7",
  m6: "minor 6",
  sus2: "sus 2",
  sus4: "sus 4",
  dim: "diminished",
  aug: "augmented",
  m7b5: "minor 7 flat 5",
  dim7: "diminished 7",
  mMaj7: "minor major 7",
};

/** A chord's name as it is said, its root by `root`; a type with no words of its own as it is written. */
export function chordWords(chord: ChordSymbol, root: string = noteText(chord.root)): string {
  const said = SAID[chord.quality];
  if (said !== undefined) return `${root} ${said}`;
  const own = noteText(chord.root);
  // With the root in other words than the written ones, what is written after it is said apart: "C sharp 7".
  return root === own ? chordText(chord) : `${root} ${chordText(chord).slice(own.length)}`;
}

/** Every chord type there is: the usual ones first, then the rest as the table lists them. */
export const CHART_ORDER: readonly ChordQualityId[] = [...USUAL, ...QUALITIES.map((o) => o.value).filter((q) => !USUAL.includes(q))];

/** Where a shape lies on the neck: its lowest fretted note, an open shape counting from the first fret it uses. */
function lowest(d: ChordDiagramVM): number {
  const rows = [...d.dots.map((x) => x.row), ...d.barres.map((b) => b.row)];
  return d.baseFret + (rows.length === 0 ? 0 : Math.min(...rows)) - 1;
}

/** The ways to play one chord, from the open position up the neck. `place` is the place in the engine's own list. */
export function shapesOf(inst: Instrument, chord: ChordSymbol): ChartShape[] {
  const r = voicings(inst, chord);
  if (!r.ok) return [];
  const n = r.value.length;
  return r.value
    .map((v, i): ChartShape => ({ diagram: chordDiagramVM(chord, v, i + 1, n), place: i }))
    .sort((a, b) => lowest(a.diagram) - lowest(b.diagram) || a.place - b.place);
}

/** The chart for a root: a chord for each type that has a shape on this instrument. None of it is marked as chosen. */
export function chartOf(inst: Instrument, root: NoteName): ChartChord[] {
  return CHART_ORDER.flatMap((quality): ChartChord[] => {
    const chord: ChordSymbol = { root, quality };
    const shapes = shapesOf(inst, chord);
    if (shapes.length === 0) return [];
    return [{ quality, symbol: chordText(chord), words: chordWords(chord), shapes, current: null }];
  });
}
