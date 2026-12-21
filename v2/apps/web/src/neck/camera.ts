import type { MarkerVM, NeckVM, Point } from "@gt/contracts";
import { neckVM } from "@gt/viewmodels";
import { fmt, toPx, type Size } from "../reference/geometry";
import { markerRadii, neckBox, OPEN_AT, type MarkerRadii } from "./layout";

/** Length of a camera move in wall-clock milliseconds. */
export const CAMERA_MS = 400;

/**
 * Where the fret wires are, counted from the nut end: entry `n` is the wire
 * fret `n` is pressed against, entry 0 the nut. Wires outside the window are
 * where they would be if the drawing went on, so two windows can be compared.
 */
export type Wires = readonly number[];

/** Highest wire worked out: well past the last fret of any guitar, as a window can end on that. */
const LAST_WIRE = 40;

const alongOf = (neck: NeckVM, p: Point): number => {
  const along = neck.orientation === "horizontal" ? p.x : p.y;
  return neck.handedness === "left" ? 1 - along : along;
};

/** The wires of a neck as shares of its length, from the ones the view-model lists. */
function shares(neck: NeckVM): Wires {
  const known = new Map(neck.fretWires.map((w) => [w.fret, alongOf(neck, w.line.from)]));
  if (neck.nut !== null) known.set(0, alongOf(neck, neck.nut.line.from));
  const frets = [...known.keys()].sort((a, b) => a - b);
  const [first, last] = [frets[0] ?? 0, frets[frets.length - 1] ?? 0];
  const at = (n: number): number => known.get(n) ?? 0;
  // Beyond the window every space is narrower than the one before by the ratio seen inside it: 1 when they are even.
  const ratio = last - first < 2 ? 1 : (at(last) - at(last - 1)) / (at(last - 1) - at(last - 2));
  const out: number[] = [];
  for (let n = first; n <= last; n++) out[n] = at(n);
  for (let n = last + 1, space = at(last) - at(last - 1); n <= LAST_WIRE; n++) out[n] = (out[n - 1] as number) + (space *= ratio);
  for (let n = first - 1, space = at(first + 1) - at(first); n >= 0; n--) out[n] = (out[n + 1] as number) - (space /= ratio);
  return out;
}

export function wiresOf(neck: NeckVM, size: Size): Wires {
  const box = neckBox(neck, size);
  const [start, length, total] = neck.orientation === "horizontal" ? [box.x, box.w, size.width] : [box.y, box.h, size.height];
  const nutEnd = neck.handedness === "left" ? total - start - length : start;
  return shares(neck).map((s) => nutEnd + s * length);
}

/** The place `x` of `wires` a position lies at: 6.5 is the middle of fret 7. Straight on beyond both ends. */
function placeIn(wires: Wires, x: number): number {
  let n = 0;
  while (n < wires.length - 2 && (wires[n + 1] as number) <= x) n++;
  const [a, b] = [wires[n] as number, wires[n + 1] as number];
  return n + (x - a) / (b - a);
}

/** The reverse of `placeIn`: pixels from the nut end of a place among the wires. */
export function pixelAt(wires: Wires, place: number): number {
  const n = Math.min(wires.length - 2, Math.max(0, Math.floor(place)));
  const [a, b] = [wires[n] as number, wires[n + 1] as number];
  return a + (place - n) * (b - a);
}

/** Eases in and out, 0 to 1. */
export const ease = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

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

/** The window as drawn: wires, disc sizes and how far from the nut end the board starts. */
interface Framing {
  wires: Wires;
  radii: MarkerRadii;
  edge: number;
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

interface Slide {
  from: Framing;
  board: NeckVM;
  leaving: CameraMove["leaving"];
  sinceMs: number;
}

/** Kept from one drawing to the next. */
export interface CameraState {
  last?: CameraView;
  slide?: Slide | undefined;
}

/** Room kept clear of frets at the end where the nut is out of view, up to the half of the first wire. */
const WIRE_HALF = 2;

function framing({ neck, size }: Pick<CameraView, "neck" | "size">): Framing {
  const wires = wiresOf(neck, size);
  const first = Math.max(0, neck.frets.loFret - 1);
  return { wires, radii: markerRadii(neck, neckBox(neck, size)), edge: neck.nut === null ? (wires[first] as number) - WIRE_HALF : 0 };
}

const mixed = (a: Framing, b: Framing, t: number): Framing => ({
  wires: a.wires.map((w, n) => mix(w, b.wires[n] as number, t)),
  radii: { context: fmt(mix(a.radii.context, b.radii.context, t)), active: fmt(mix(a.radii.active, b.radii.active, t)) },
  edge: mix(a.edge, b.edge, t),
});

/** The board over both windows. Only its frets and dots are drawn, so the tuning does not matter. */
function boardOver(a: NeckVM, b: NeckVM): NeckVM {
  const capo = [a, b].some((n) => n.nut?.kind === "capo") ? 1 : 0;
  return neckVM({
    instrument: { tuning: a.stringLines.map(() => 0), capo, frets: LAST_WIRE },
    viewport: { loFret: Math.min(a.frets.loFret, b.frets.loFret), hiFret: Math.max(a.frets.hiFret, b.frets.hiFret) },
    orientation: b.orientation,
    handedness: b.handedness,
  });
}

const sameWindow = (a: NeckVM, b: NeckVM): boolean => a.frets.loFret === b.frets.loFret && a.frets.hiFret === b.frets.hiFret;

/** True when `b` shows the same neck as `a` in another window, at the same size, in the same run of the music. */
function continues(a: CameraView, b: CameraView): boolean {
  return (
    a.nowMs !== undefined &&
    b.nowMs !== undefined &&
    a.cut === b.cut &&
    a.size.width === b.size.width &&
    a.size.height === b.size.height &&
    a.neck.orientation === b.neck.orientation &&
    a.neck.handedness === b.neck.handedness &&
    a.neck.strings === b.neck.strings
  );
}

/** The notes of `last` that `view` leaves out. A pattern that changed with the window is left dimmed, as it is on the board. */
function leavingOf(last: CameraView, view: CameraView): MarkerVM[] {
  const { loFret, hiFret } = view.neck.frets;
  const changed = last.title !== view.title;
  return last.markers
    .filter((m) => (m.kind === "context" || (m.kind === "visiting" && !changed)) && m.fret > 0 && (m.fret < loFret || m.fret > hiFret))
    .map((m) => (changed ? { ...m, tier: "dimmed" as const } : m));
}

/**
 * Follows the fret window from drawing to drawing. Returns the camera move
 * under way at `view.nowMs`, or null when the neck is at rest: always when
 * paused, with reduced motion (`still`), and after a cut. Drawing the same view
 * twice gives the same answer.
 */
export function cameraMove(state: CameraState, view: CameraView, still: boolean): CameraMove | null {
  const { last } = state;
  const { neck, size, nowMs } = view;
  if (last === undefined || still || nowMs === undefined || !continues(last, view)) state.slide = undefined;
  else if (!sameWindow(last.neck, neck)) {
    // A second move during the first one starts from what is on the screen.
    state.slide = {
      from: framingAt(state.slide, last, nowMs),
      board: boardOver(state.slide?.board ?? last.neck, neck),
      leaving: { neck: last.neck, markers: leavingOf(last, view) },
      sinceMs: nowMs,
    };
  } else if (state.slide !== undefined && nowMs - state.slide.sinceMs >= CAMERA_MS) state.slide = undefined;
  state.last = view;

  const { slide } = state;
  if (slide === undefined) return null;
  const { wires, radii, edge } = framingAt(slide, view, nowMs as number);
  const box = neckBox(neck, size);
  const horizontal = neck.orientation === "horizontal";
  const mirrored = neck.handedness === "left";
  const total = horizontal ? size.width : size.height;
  const end = pixelAt(wiresOf(neck, size), neck.frets.hiFret) + WIRE_HALF;
  const start = mirrored ? total - end : edge;
  const length = end - edge;
  const placesOf = new Map<NeckVM, Wires>();

  return {
    board: slide.board,
    leaving: slide.leaving,
    radii,
    shown: horizontal ? { x: start, y: 0, width: length, height: size.height } : { x: 0, y: start, width: size.width, height: length },
    place(of, p) {
      const own = placesOf.get(of) ?? shares(of);
      placesOf.set(of, own);
      const at = placeIn(own, alongOf(of, p));
      // Behind the nut there are only open strings, and those keep their place in the margin.
      const along = at < -1e-9 ? OPEN_AT : pixelAt(wires, at);
      const final = fmt(mirrored ? total - along : along);
      const across = toPx(p, box);
      return horizontal ? { x: final, y: across.y } : { x: across.x, y: final };
    },
  };
}

/** The window as it is drawn at `nowMs`: `view`'s own, or on the way to it. */
function framingAt(slide: Slide | undefined, view: CameraView, nowMs: number): Framing {
  const to = framing(view);
  return slide === undefined ? to : mixed(slide.from, to, ease((nowMs - slide.sinceMs) / CAMERA_MS));
}
