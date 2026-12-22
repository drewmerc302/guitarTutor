/**
 * A drill through the keys (ledger J70): one thing, a note everywhere on the neck, a chord, an arpeggio or a position
 * of a scale, moved through twelve keys in fourths, fifths or half steps, a few bars each. Not made yet: this is the
 * shape of it, which the tests ask for.
 */

import type { CameraPolicy, FretboardFrame, NoteName } from "@gt/contracts";
import { no, type Made } from "./make";
import type { PreparedPiece } from "./host/protocol";
import type { DrillRecipe } from "./storage/types";
import type { DrillOrder } from "./types";

/** How many beats before a key ends the next one starts to show. */
export const NEXT_KEY_BEATS = 2;

/** How the notes of a key are played: eighths, triplets or sixteenths. */
export type DrillRhythm = "eighths" | "triplets" | "sixteenths";

/** A drill as made. */
export interface Drilled {
  piece: PreparedPiece;
  title: string;
  keys: readonly string[];
  rhythm: DrillRhythm | null;
  upAndBack: boolean;
  camera: CameraPolicy | null;
}

export function drillKeys(_order: DrillOrder, _start: NoteName): NoteName[] {
  return [];
}

export function drillTitle(_recipe: DrillRecipe, _scaleLabel?: string): string {
  return "";
}

export function drillMade(_recipe: DrillRecipe, _title?: string): Made<Drilled> {
  return no("not-made", "Drills through the keys are not made yet.");
}

export function drillPiece(_recipe: DrillRecipe, _title: string): Made {
  return no("not-made", "Drills through the keys are not made yet.");
}

export function withNextKey(_piece: PreparedPiece, frame: FretboardFrame): FretboardFrame {
  return frame;
}
