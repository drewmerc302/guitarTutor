import type { MarkerVM, NeckVM, Point } from "@gt/contracts";
import type { Size } from "../reference/geometry";
import type { MarkerRadii } from "./layout";

export const CAMERA_MS = 400;

/**
 * Where the fret wires are, counted from the nut end: entry `n` is the wire
 * fret `n` is pressed against, entry 0 the nut. Wires outside the window are
 * where they would be if the drawing went on, so two windows can be compared.
 */
export type Wires = readonly number[];

/** What the neck was asked to draw, as far as the camera is concerned. */
export interface CameraView {
  neck: NeckVM;
  size: Size;
  markers: readonly MarkerVM[];
  title: string;
  /** Left out while paused. */
  nowMs: number | undefined;
  /** Changes with a seek and with another piece. */
  cut: string | number | undefined;
}

/** A camera move under way, as it stands at one moment. */
export interface CameraMove {
  /** The board from the first fret of the old window to the last of the new one, or the other way round. */
  board: NeckVM;
  /** Notes of the old window that the new one leaves out, placed on the old neck; drawn until they have slid away. */
  leaving: { neck: NeckVM; markers: readonly MarkerVM[] };
  radii: MarkerRadii;
  /** The part of the drawing the board shows in, in pixels: beyond it the frets are cut off. */
  shown: { x: number; y: number; width: number; height: number };
  /** Where a point given for `neck` is drawn at this moment. */
  place(neck: NeckVM, p: Point): Point;
}

/** Kept from one drawing to the next. */
export interface CameraState {
  last?: CameraView;
}

export const cameraMove: (state: CameraState, view: CameraView, still: boolean) => CameraMove | null = () => null;
