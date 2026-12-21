import type { Handedness, MarkerVM, NeckVM, Orientation, Point, Segment } from "@gt/contracts";

/** Width of one bold sans-serif character as a fraction of the font size. */
const CHAR_WIDTH = 0.62;

/**
 * Label font size in pixels: `radius * 0.95` (at least 8), made smaller so a
 * label of `chars` characters fits inside a disc of `radius * scale` (never
 * below 6). One- and two-character labels keep the plain size.
 */
export function labelFontSize(radius: number, scale: number, chars: number): number {
  const plain = Math.max(8, radius * 0.95);
  const fits = (2 * radius * scale * 0.95) / (CHAR_WIDTH * Math.max(1, chars));
  return fmt(Math.max(6, Math.min(plain, fits)));
}

/**
 * The markers in ascending `z` (stable). The view-model lists them by kind,
 * which is nearly but not always that order (a bend origin follows its active
 * marker), so this checks first and returns the same array, with no copy and
 * no sort, when they already are.
 */
export function inZOrder(markers: readonly MarkerVM[]): readonly MarkerVM[] {
  for (let i = 1; i < markers.length; i++) {
    if ((markers[i] as MarkerVM).z < (markers[i - 1] as MarkerVM).z) return [...markers].sort((a, b) => a.z - b.z);
  }
  return markers;
}

/** Pixel size of a drawing. */
export interface Size {
  width: number;
  height: number;
}

/** Space kept free around the drawing area, in pixels. */
export interface Pad {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A rectangle in pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Rounds to two decimals so the DOM output is short and stable; never -0. */
export function fmt(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

/** The drawing area left after the padding is removed; extents never go negative. */
export function innerBox(size: Size, pad: Pad): Box {
  return {
    x: pad.left,
    y: pad.top,
    w: Math.max(0, size.width - pad.left - pad.right),
    h: Math.max(0, size.height - pad.top - pad.bottom),
  };
}

/**
 * Padding that leaves room for the fret numbers on the edge that carries them,
 * and at both ends of the neck for an open-string marker, which the view-model
 * puts just outside the first fret when the camera window does not start at the
 * nut (or, left-handed, outside the last).
 */
export function neckPadding(orientation: Orientation, handedness: Handedness): Pad {
  return orientation === "horizontal"
    ? { left: 28, right: 28, top: 12, bottom: 28 }
    : { left: handedness === "right" ? 28 : 12, right: handedness === "right" ? 12 : 28, top: 28, bottom: 28 };
}

/** Maps a unit-box point into a pixel box. */
export function toPx(p: Point, box: Box): Point {
  return { x: fmt(box.x + p.x * box.w), y: fmt(box.y + p.y * box.h) };
}

/**
 * Marker radius in pixels: 0.42 of the smaller of the string spacing and the
 * narrowest fret space, kept between 4 and 18 pixels.
 */
export function markerRadius(neck: Pick<NeckVM, "orientation" | "strings" | "fretWires">, box: Box): number {
  const horizontal = neck.orientation === "horizontal";
  const stringSpacing = (horizontal ? box.h : box.w) / Math.max(1, neck.strings);
  const along = neck.fretWires
    .map((w) => (horizontal ? w.line.from.x * box.w : w.line.from.y * box.h))
    .sort((a, b) => a - b);
  let narrowest = Number.POSITIVE_INFINITY;
  for (let i = 1; i < along.length; i++) narrowest = Math.min(narrowest, (along[i] as number) - (along[i - 1] as number));
  const room = Math.min(stringSpacing, narrowest);
  return Math.min(18, Math.max(4, 0.42 * room));
}

/** A string as pixel points: its two ends, through the deflection point when it is bent. */
export function stringPath(line: Segment, deflection: Point | undefined, box: Box): Point[] {
  const ends = [toPx(line.from, box), toPx(line.to, box)] as const;
  return deflection === undefined ? [ends[0], ends[1]] : [ends[0], toPx(deflection, box), ends[1]];
}

/** SVG `points` attribute text. */
export function pointsAttr(points: readonly Point[]): string {
  return points.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(" ");
}

/** Pixel y of tab line `string` (1 on top) among `lines` lines spread over the box height. */
export function ribbonLineY(string: number, lines: number, box: Box): number {
  if (lines <= 1) return fmt(box.y + box.h / 2);
  return fmt(box.y + ((string - 1) / (lines - 1)) * box.h);
}
