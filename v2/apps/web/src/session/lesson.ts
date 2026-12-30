/** What of each lesson goes on its printed sheet. How it is drawn there is in `lessonSheet`. */

import type { Instrument, StrumGridVM } from "@gt/contracts";
import type { Drilled } from "./drill";
import type { SheetBar, SheetBox, SheetPart } from "./lessonSheet";
import { presetName } from "./tuning";
import type { ExploreState, ProgressionBox, StrumChordState } from "./types";

const PITCHES = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];

/** The strings by name, the highest first and that one in small print, as tab has them. A capo changes what they sound, and not what they are called. */
export function sheetStrings({ tuning }: Pick<Instrument, "tuning">): string[] {
  const names = tuning.map((midi) => PITCHES[midi % 12] ?? "");
  return names.map((name, i) => (i === 0 && name === names[names.length - 1] ? name.toLowerCase() : name));
}

/** The tuning in words, and the capo when there is one. */
export function tuningFacts({ tuning, capo }: Instrument): string[] {
  const name = presetName(tuning);
  const words = name === undefined ? `Tuned ${[...tuning].reverse().map((midi) => PITCHES[midi % 12] ?? "").join(" ")}` : name.replace(/^(.*?)(?= \(|$)/, "$1 tuning");
  return [words, ...(capo === 0 ? [] : [`Capo on ${String(capo)}, frets are counted from it`])];
}

/** The strokes of a pattern under every bar. The pattern begins again with each chord. `long` is the bars it runs over. */
export function barsToStrum(chords: readonly Pick<StrumChordState, "name" | "numeral" | "bars">[], grid: StrumGridVM, long: number): SheetBar[] {
  const each = grid.slots.length / Math.max(1, long);
  return chords.flatMap(({ name, numeral, bars }, c) =>
    Array.from({ length: bars }, (_, i): SheetBar => ({ chord: name, numeral, first: i === 0 && chords[c - 1]?.name !== name, slots: grid.slots.slice((i % long) * each, ((i % long) + 1) * each) })),
  );
}

/** The chords of a progression, each shape once, in the order they come. */
export function progressionBoxes(boxes: readonly ProgressionBox[]): SheetBox[] {
  const seen = new Set<string>();
  return boxes.flatMap(({ diagram, name }): SheetBox[] => {
    if (diagram === null) return [];
    const shape = JSON.stringify([name, diagram.baseFret, diagram.dots.map((d) => [d.string, d.row]), diagram.open]);
    if (seen.has(shape)) return [];
    seen.add(shape);
    return [{ diagram, name }];
  });
}

/** A drill through the keys: chords as boxes in the order they are played, anything else as tab with the key over the place it begins. */
export function keysParts({ piece, keys, diagrams, where }: Drilled, strings: readonly string[]): SheetPart[] {
  if (diagrams.length > 0) {
    return [{ kind: "boxes", heading: "The chords, in the order they are played", boxes: diagrams.map((diagram, i) => ({ diagram, name: keys[i] ?? diagram.name, label: where[i] })) }];
  }
  const marks = piece.track.map((segment, i) => ({ tick: segment.startTick, name: keys[i] ?? segment.title, where: where[i] }));
  return [{ kind: "tab", heading: "Tab", timeline: piece.timeline, strings, marks }];
}

/** The neck of the lesson, and under it the shapes that go with it. */
export function neckParts(e: ExploreState, instrument: Instrument): SheetPart[] {
  const strings = sheetStrings(instrument);
  if (e.type === "chord" && e.chordView === "chart") {
    const boxes = e.chart.flatMap(({ symbol, shapes, current }): SheetBox[] => {
      const shape = shapes[current ?? 0];
      return shape === undefined ? [] : [{ diagram: shape.diagram, name: symbol }];
    });
    return boxes.length === 0 ? [] : [{ kind: "boxes", heading: "Every type of chord", boxes }];
  }
  const parts: SheetPart[] = [{ kind: "neck", frets: e.neck.frets, strings, capo: instrument.capo, markers: e.markers }];
  if (e.type === "chord" && e.voicings.length > 0) {
    parts.push({ kind: "boxes", heading: "Ways to play it", boxes: e.voicings.map((diagram, i) => ({ diagram, name: diagram.name, chosen: i === e.voicingIndex })) });
  } else if (e.triads !== null && e.triads.shapes.length > 0) {
    const { shapes, picked } = e.triads;
    parts.push({ kind: "boxes", heading: "Up the neck", boxes: shapes.map(({ diagram, label }, i) => ({ diagram, name: diagram.name, label, chosen: i === picked })) });
  } else if (e.type === "intervals" && e.intervals.shapes.length > 0) {
    if (e.intervals.line !== "") parts.unshift({ kind: "words", words: e.intervals.line });
    const degree = e.intervals.list.find((x) => x.on)?.degree;
    parts.push({ kind: "boxes", heading: "From a root on each string", interval: degree ?? "", boxes: e.intervals.shapes.map(({ diagram, label }) => ({ diagram, name: label })) });
  }
  return parts;
}

/** The notes of what is on the neck, by name and by degree. */
export const noteFacts = (e: ExploreState): string[] => (e.chordView === "chart" && e.type === "chord" ? [] : [`Notes ${e.detail.notes.join(" ")}`, `Degrees ${e.detail.degrees.join(" ")}`]);
