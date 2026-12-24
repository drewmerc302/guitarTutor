/** Which line of the glossary goes with what is on view: a type, the lens, an item of the key. */

import type { ChordQualityId, ScaleId } from "@gt/contracts";
import { CHORD_LINES, DOT_LINES, SCALE_LINES, WORDS, type DotLineId, type ExploreState, type LensType } from "../../session";
import type { KeyItemId } from "./words";

/** The line of a type of a lens: a scale for a scale lens, a chord type for the others that have types. */
export function typeLine(type: LensType, value: string): string | undefined {
  if (type === "intervals") return undefined;
  return type === "scale" ? SCALE_LINES[value as ScaleId] : CHORD_LINES[value as ChordQualityId];
}

/** What the lens on view is. A set of intervals has no type of its own: the line says what an interval is. */
export function lensLine({ choice }: Pick<ExploreState, "choice">): string {
  switch (choice.type) {
    case "scale":
      return SCALE_LINES[choice.scale];
    case "intervals":
      return WORDS.find((w) => w.word === "interval")?.line ?? "";
    default:
      return CHORD_LINES[choice.quality];
  }
}

/** The line of an item of the key. The faint notes read by the lens: an arpeggio's, or else a scale's. */
export function dotLine(id: KeyItemId, type: LensType): string {
  const line: DotLineId = id === "faint" ? (type === "arpeggio" ? "faintArpeggio" : "faintScale") : id === "pick" ? "pickOrder" : id;
  return DOT_LINES[line];
}
