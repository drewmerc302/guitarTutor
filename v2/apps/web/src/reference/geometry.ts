import type { NeckVM, Orientation, Point, Segment } from "@gt/contracts";

// Stub: replaced by the real geometry helpers in the feature commit.
const todo = (): never => {
  throw new Error("not implemented");
};

export interface Size {
  width: number;
  height: number;
}
export interface Pad {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const fmt: (n: number) => number = todo;
export const innerBox: (size: Size, pad: Pad) => Box = todo;
export const neckPadding: (orientation: Orientation) => Pad = todo;
export const toPx: (p: Point, box: Box) => Point = todo;
export const markerRadius: (neck: Pick<NeckVM, "orientation" | "strings" | "fretWires">, box: Box) => number = todo;
export const stringPath: (line: Segment, deflection: Point | undefined, box: Box) => Point[] = todo;
export const pointsAttr: (points: readonly Point[]) => string = todo;
export const ribbonLineY: (string: number, lines: number, box: Box) => number = todo;
