import type { NeckVM } from "@gt/contracts";
import { neckSize } from "../../neck";

/** Pixels of a drawing. */
export interface DrawingSize {
  width: number;
  height: number;
}

/** The neck takes this much of the height of the window (04 section 1: at least 55%). */
export const NECK_SHARE = 0;

/** What is assumed of the window before it is measured. */
export const DEFAULT_WINDOW = { width: 1180, height: 820 } as const;

/** Pixels of the drawing for a neck `width` pixels wide in a window `windowHeight` high. */
export function drawingSize(neck: NeckVM, width: number, _windowHeight: number): DrawingSize {
  return neckSize(neck, width);
}
