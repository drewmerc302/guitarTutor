import type { NeckVM, Point, Segment } from "@gt/contracts";
import { fmt, innerBox, toPx, type Box, type Pad, type Size } from "../reference/geometry";

/** Smallest marker sizes, as radii in pixels: 28 px across for the context layer, 36 px for a sounding note. */
export const MIN_CONTEXT_RADIUS = 14;
export const MIN_ACTIVE_RADIUS = 18;
const MAX_CONTEXT_RADIUS = 21;
const MAX_ACTIVE_RADIUS = 29;

/** Pixels between two strings: wide enough that a bend's amount fits between two rows of discs. */
const STRING_SPACING = 70;
/** Narrowest fret space the drawing will go to before it grows. */
const MIN_FRET_SPACE = 34;

/** Capital height of the display face, in em. */
const CAP_HEIGHT = 0.8;
/** Width of one character of the display face at the weights used, in em. */
const CHAR_WIDTH = 0.44;

export interface MarkerRadii {
  context: number;
  active: number;
}

const BRIDGE_END = 28;

/** Whether the nut is at the far end of the drawing: on the right for a left-handed player. An upright neck always has it on top. */
export function nutLast(neck: NeckVM): boolean {
  return neck.handedness === "left" && neck.orientation === "horizontal";
}

/** Whether an upright neck has its fret numbers on the left: they stand beside the lowest string, which is on the right for a left-handed player. */
const numbersLeft = (neck: NeckVM): boolean => neck.handedness === "right";

/** The open column's share of the board's length. */
function openShare(neck: NeckVM): number {
  if (neck.openColumn === null) return 0;
  return neck.orientation === "horizontal" ? neck.openColumn.w : neck.openColumn.h;
}

/** Pixels between the strings at the least on a window of the usual height, and at the least on a short one (J78, CX-03). */
export const SPACING_USUAL = 26;
export const SPACING_SHORT = 20;
/** Pixels above and below the strings in a drawing as high as the usual least, and in one as high as the short least, where the rings of the outer strings and the fret numbers are given only what they need. */
const ACROSS_USUAL = { top: 20, bottom: 44 };
const ACROSS_SHORT = { top: 14, bottom: 38 };

/** The height of a horizontal neck of `strings` strings with the strings `spacing` apart at its margins `m`. */
export const heightWith = (strings: number, spacing: number, m: { top: number; bottom: number }): number => spacing * strings + m.top + m.bottom;

/**
 * Above and below the strings: the usual margins, which close to the short ones as the drawing is lower than the usual
 * least, evenly, so that the spacing never jumps. Without a height, the usual.
 */
function acrossMargins(strings: number, height: number | undefined): { top: number; bottom: number } {
  if (height === undefined) return ACROSS_USUAL;
  const [low, high] = [heightWith(strings, SPACING_SHORT, ACROSS_SHORT), heightWith(strings, SPACING_USUAL, ACROSS_USUAL)];
  const t = clamp((height - low) / (high - low), 0, 1);
  return { top: ACROSS_SHORT.top + (ACROSS_USUAL.top - ACROSS_SHORT.top) * t, bottom: ACROSS_SHORT.bottom + (ACROSS_USUAL.bottom - ACROSS_SHORT.bottom) * t };
}

/** The least height of a neck of `strings` strings, with the strings `SPACING_USUAL` apart, or `SPACING_SHORT` on a short window. */
export const leastAcross = (strings: number, short: boolean): number => (short ? heightWith(strings, SPACING_SHORT, ACROSS_SHORT) : heightWith(strings, SPACING_USUAL, ACROSS_USUAL));

/** The center of an open-string marker on an upright neck, and on a whole neck lying down, in pixels from the nut end. */
const OPEN_UPRIGHT = 50;
const OPEN_WHOLE = 30;
/** From this many frets in view a neck is a whole one: more than the window that follows the music ever has. */
const WHOLE_FROM_FRETS = 20;
const isWhole = (neck: NeckVM): boolean => neck.orientation === "horizontal" && neck.frets.hiFret - neck.frets.loFret >= WHOLE_FROM_FRETS;

/**
 * Center of an open-string marker, in pixels from the nut end of a drawing `height` pixels high. Behind the nut there
 * are only the open strings, so it is as near the end as a sounding one can be with its ring whole, at the size the
 * strings give it. On a whole neck, which needs its length for the high frets, it is nearer, and the ring closes in
 * (`openRoom`).
 */
export function openAt(neck: NeckVM, height?: number): number {
  if (neck.orientation === "vertical") return OPEN_UPRIGHT;
  if (isWhole(neck)) return OPEN_WHOLE;
  const m = acrossMargins(neck.strings, height);
  const spacing = height === undefined ? STRING_SPACING : (height - m.top - m.bottom) / Math.max(1, neck.strings);
  return clamp(0.415 * spacing, MIN_ACTIVE_RADIUS, MAX_ACTIVE_RADIUS) + 18;
}

/** Where the nut is drawn, in pixels from the nut end: as far past the open strings' markers as they are from the end. */
export const nutAt = (neck: NeckVM, height?: number): number => (neck.orientation === "vertical" ? 98 : 2 * openAt(neck, height) + 2);

/** Paper between the nut and the first fret in view where frets are left out between them: the neck does not go on there. */
export const OPEN_BREAK = 24;

/** Where the board starts, in pixels from the nut end, where the nut is not on it: past the open strings, a nut of their own and the break. */
const boardFrom = (neck: NeckVM, height?: number): number => nutAt(neck, height) + OPEN_BREAK;

/** The most a sounding open string may reach, paper included: up to the end of the drawing, and to the nut. */
export const openRoom = (neck: NeckVM, height?: number): number => openAt(neck, height) - 2;

/**
 * Margins of a drawing `length` pixels long: fret numbers below, open strings
 * and the neck running on at the ends. With the nut in view the margin takes up
 * whatever the view-model's open column, which grows with the board, does not
 * fill (it is negative for a very long one), so the nut never moves.
 */
function margins(neck: NeckVM, length: number, height?: number): Pad {
  const share = openShare(neck);
  const nutEnd = neck.nut === null ? boardFrom(neck, height) : (nutAt(neck, height) - share * (length - BRIDGE_END)) / (1 - share);
  const [first, last] = nutLast(neck) ? [BRIDGE_END, nutEnd] : [nutEnd, BRIDGE_END];
  return neck.orientation === "horizontal"
    ? { left: first, right: last, ...acrossMargins(neck.strings, height) }
    : numbersLeft(neck)
      ? { left: 44, right: 12, top: first, bottom: last }
      : { left: 12, right: 44, top: first, bottom: last };
}

/** Where a fret's number is centered, from its place at the edge of the board (`edge`, in pixels). */
export function numberAt(neck: NeckVM, edge: Point): Point {
  return neck.orientation === "horizontal" ? { x: edge.x, y: fmt(edge.y + 26) } : { x: fmt(edge.x + (numbersLeft(neck) ? -24 : 24)), y: edge.y };
}

/** Size of a fret number in pixels of the drawing (the drawing is scaled by S as a whole, DX-01). */
export const FRET_NUMBER_PX = 24;
/** Width of one digit of the display face at its heaviest, in em (measured: 0.49 to 0.5). */
const DIGIT_WIDTH = 0.5;
/** Paper kept between two fret numbers. */
const NUMBER_GAP = 6;
/** The frets with an inlay: the ones that keep their numbers where the frets are too narrow for all of them (DX-07). */
export const INLAY_FRETS: readonly number[] = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24];
/** Which inlay frets give way first where even they are too close: the octave and the ends of the board last. */
const KEEP_FIRST = [12, 24, 5, 7, 9, 3, 15, 17, 19, 21];

/** Width of a fret number as drawn, in pixels of the drawing. */
export const fretNumberWidth = (label: string, px: number = FRET_NUMBER_PX): number => [...label].length * DIGIT_WIDTH * px;

/**
 * The fret numbers to draw, each where it is centered in the drawing (DX-07). Every fret is numbered where every number
 * fits its place with some paper to the next; where the frets are too narrow for that, only the inlay frets are, and of
 * those none that would touch another (the octave kept first). Along an upright neck a number takes its height, not its width.
 */
export function shownFretNumbers(neck: NeckVM, box: Box, place: (p: Point) => Point = (p) => toPx(p, box)): { fret: number; label: string; at: Point }[] {
  const horizontal = neck.orientation === "horizontal";
  const all = neck.fretNumbers.map((n) => ({ fret: n.fret as number, label: n.label, at: numberAt(neck, place(n.at)) }));
  const along = (n: { at: Point }): number => (horizontal ? n.at.x : n.at.y);
  const size = (label: string): number => (horizontal ? fretNumberWidth(label) : CAP_HEIGHT * FRET_NUMBER_PX);
  const clear = (a: { label: string; at: Point }, b: { label: string; at: Point }): boolean => Math.abs(along(a) - along(b)) >= (size(a.label) + size(b.label)) / 2 + NUMBER_GAP;
  const sorted = [...all].sort((a, b) => along(a) - along(b));
  if (sorted.every((n, i) => i === 0 || clear(sorted[i - 1] as (typeof sorted)[number], n))) return all;
  const kept: typeof all = [];
  const rank = (fret: number): number => {
    const at = KEEP_FIRST.indexOf(fret);
    return at < 0 ? KEEP_FIRST.length : at;
  };
  for (const n of [...all].filter((m) => INLAY_FRETS.includes(m.fret)).sort((a, b) => rank(a.fret) - rank(b.fret))) if (kept.every((k) => clear(k, n))) kept.push(n);
  return all.filter((n) => kept.includes(n));
}

/** The narrowest fret space as a fraction of the board's length. */
function narrowestFret(neck: NeckVM): number {
  const at = neck.fretWires.map((w) => (neck.orientation === "horizontal" ? w.line.from.x : w.line.from.y)).sort((a, b) => a - b);
  let narrowest = 1;
  for (let i = 1; i < at.length; i++) narrowest = Math.min(narrowest, (at[i] as number) - (at[i - 1] as number));
  return Math.max(narrowest, 1e-3);
}

/**
 * The drawing for `length` pixels along the neck: across the strings it is as
 * deep as the strings need, and along the neck it grows past `length` when the
 * narrowest fret would not fit a marker. Markers never shrink below their
 * minimum to fit.
 */
export function neckSize(neck: NeckVM, length: number): Size {
  const board = MIN_FRET_SPACE / narrowestFret(neck);
  const least = Math.ceil(board * (1 - openShare(neck)) + (neck.nut === null ? boardFrom(neck) : nutAt(neck)) + BRIDGE_END);
  const long = Math.max(length, least);
  const pad = margins(neck, long);
  const across = STRING_SPACING * neck.strings;
  return neck.orientation === "horizontal"
    ? { width: long, height: across + pad.top + pad.bottom }
    : { width: across + pad.left + pad.right, height: long };
}

/** The board inside the drawing: what is left after the margins for numerals, open strings and the neck running on. */
export function neckBox(neck: NeckVM, size: Size): Box {
  const horizontal = neck.orientation === "horizontal";
  return innerBox(size, margins(neck, horizontal ? size.width : size.height, horizontal ? size.height : undefined));
}

/**
 * A point of the unit box in pixels. Along the neck the view-model puts open
 * strings in a column too narrow for a sounding marker, or, when the nut is out
 * of view, anywhere up to half a neck outside the drawing: here they always sit
 * in the margin at the nut end, clear of the nut and of the first fret.
 */
export function toDrawing(neck: NeckVM, box: Box, size: Size, p: Point): Point {
  const at = toPx(p, box);
  const horizontal = neck.orientation === "horizontal";
  const mirrored = nutLast(neck);
  const length = horizontal ? size.width : size.height;
  const along = horizontal ? at.x : at.y;
  const fromNut = mirrored ? length - along : along;
  const share = mirrored ? 1 - (horizontal ? p.x : p.y) : horizontal ? p.x : p.y;
  const open = openAt(neck, size.height);
  const placed = share < openShare(neck) ? open : Math.max(open, fromNut);
  const final = fmt(mirrored ? length - placed : placed);
  return horizontal ? { x: final, y: at.y } : { x: at.x, y: final };
}

/** Pixels between two strings. */
export function stringSpacing(neck: NeckVM, box: Box): number {
  return (neck.orientation === "horizontal" ? box.h : box.w) / Math.max(1, neck.strings);
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Spacing between strings, in pixels, at and above which the markers keep their sizes (CX-03). */
export const FULL_MARKER_SPACING = 30;

/** How much of its size a marker keeps where the strings are `spacing` pixels apart: all of it from 30 on, in proportion below that. */
export const markerScale = (spacing: number): number => Math.min(1, spacing / FULL_MARKER_SPACING);

/**
 * Radius of a ring drawn `offset` outside a marker of `radius`, where the strings are `spacing` apart. From 30 px on it is
 * the full offset; below that the offset closes in to 2 px at 26, so that the rings of neighboring strings do not run into
 * each other (a11y 5).
 */
export function ringRadius(radius: number, spacing: number, offset: number): number {
  const keep = clamp((spacing - 26) / (FULL_MARKER_SPACING - 26), 0, 1);
  return radius + 2 + (offset - 2) * keep;
}

export function markerRadii(neck: NeckVM, box: Box): MarkerRadii {
  const fret = narrowestFret(neck) * (neck.orientation === "horizontal" ? box.w : box.h);
  const spacing = stringSpacing(neck, box);
  const room = Math.min(spacing, fret);
  // Only a horizontal neck is ever drawn with its strings closer than a marker needs; an upright one keeps them 46 apart.
  const keep = neck.orientation === "horizontal" ? markerScale(spacing) : 1;
  // Where the strings are closer than the usual least (a short window, J78), no marker is as wide as the strings are apart.
  const cap = neck.orientation === "horizontal" && spacing < SPACING_USUAL ? markerLimit(spacing) : Number.POSITIVE_INFINITY;
  return {
    context: fmt(Math.min(cap, clamp(0.3 * room, MIN_CONTEXT_RADIUS * keep, MAX_CONTEXT_RADIUS))),
    active: fmt(Math.min(cap, clamp(0.415 * room, MIN_ACTIVE_RADIUS * keep, MAX_ACTIVE_RADIUS))),
  };
}

/** Line weight of a string: 1.2 px for the first to 2.9 px for the last. */
export function stringWeight(string: number, strings: number): number {
  return 1.2 + (1.7 * (string - 1)) / Math.max(1, strings - 1);
}

/**
 * A string in pixels, through the deflection point when it is bent. It runs from
 * edge to edge of the drawing: past the last fret shown the neck goes on, and
 * past the nut there is the open column. While the camera moves, `moving` says
 * where the nut (if there is one near) and the bent point are drawn.
 */
export function stringPoints(
  neck: NeckVM,
  line: Segment,
  deflection: Point | undefined,
  box: Box,
  size: Size,
  moving?: { nut: Point | null; place(p: Point): Point },
): Point[] {
  const horizontal = neck.orientation === "horizontal";
  // A point of the string's line at the start or the end of the drawing.
  const edge = (p: Point): Point => {
    const c = toPx(p, box);
    if (horizontal) return { x: p.x < 0.5 ? 0 : size.width, y: c.y };
    return { x: c.x, y: p.y < 0.5 ? 0 : size.height };
  };
  if (deflection === undefined) return [edge(line.from), edge(line.to)];
  // A bent string pivots on the nut: what is behind it does not move.
  const nutAt = moving !== undefined ? moving.nut : neck.nut === null ? null : toPx(neck.nut.line.from, box);
  const nut = nutAt === null ? [] : [horizontal ? { x: nutAt.x, y: edge(line.from).y } : { x: edge(line.from).x, y: nutAt.y }];
  return [edge(line.from), ...nut, moving?.place(deflection) ?? toDrawing(neck, box, size, deflection), edge(line.to)];
}

/** The least a label of one or two characters is set at, whatever the disc: no text is under 16 px (04 section 3.1, the fit rule). */
const LABEL_LEAST = 16;
/** Where the strings are closer than the usual least a marker's label may go down to this (J78): it scales with its marker. */
const LABEL_LEAST_TIGHT = 11;

/** The least size of a marker's label where the strings are `spacing` apart. */
export const labelLeast = (spacing: number): number => (spacing < SPACING_USUAL ? LABEL_LEAST_TIGHT : LABEL_LEAST);

/** The largest radius of a marker, rings included, where the strings are `spacing` apart: 2 px of paper stay between neighbors. */
export const markerLimit = (spacing: number): number => (spacing - 2) / 2;

/** Size of a label of `chars` characters in wood type on a disc of `radius`. */
export function labelPx(radius: number, chars: number, least: number = LABEL_LEAST): number {
  const plain = Math.max(radius * 1.24, radius >= MIN_ACTIVE_RADIUS ? 24 : 0, least);
  const fits = (1.8 * radius) / (CHAR_WIDTH * Math.max(1, chars));
  return fmt(Math.min(plain, chars <= 2 ? Math.max(fits, least) : fits));
}

/** Radius of the duration ring round a sounding marker of radius `r`: it clears the second print. */
export const durationRadius = (r: number): number => r + 12;

/** How far the second print of a marker slips, to the right and down, in marker radii. */
export const SLIP = 0.22;
/** The duration ring's width where there is little room round a sounding note (J78): it and the note inside it fit in the room. */
export const TIGHT_RING = 2.5;
/** Width of a sounding note's heavy edge. */
const SOUNDING_EDGE = 5;

/** How a sounding note is drawn in the room it has: its disc, the duration ring round it and its width, the paper cleared round that. */
export interface SoundingRings {
  disc: number;
  ring: number;
  stroke: number;
  paper: number;
  /** Thin-edged and in register, the ring at the edge of the room (J78), where the print could not slip in it. */
  tight: boolean;
}

/**
 * A sounding note of radius `r` in `room` (the most it may reach, paper included) where the strings are `spacing`
 * apart. With room it is as it always was: the ring 12 px out and 4 px wide, paper 2 px past it. With less, the
 * ring and the paper close in and thin, and the disc gives way only when they cannot; where even that leaves the
 * disc small, or the strings are closer than the usual least, it is drawn as J78 draws it: the ring at the edge of
 * the room, the edge thin and the print in register. A second ring (`double`) comes out of the room too.
 */
export function soundingRings(r: number, room: number, spacing: number, double = false): SoundingRings {
  if (spacing >= SPACING_USUAL && room >= r + 16) return { disc: r, ring: durationRadius(r), stroke: 4, paper: r + 16, tight: false };
  const tight: SoundingRings = { disc: Math.min(r, room - TIGHT_RING - 0.5 - 0.75 - (double ? 1.75 : 0)), ring: room - TIGHT_RING / 2, stroke: TIGHT_RING, paper: room, tight: true };
  if (spacing < SPACING_USUAL) return tight;
  const t = clamp((room - (r + 8)) / 8, 0, 1);
  const stroke = TIGHT_RING + 1.5 * t;
  const ring = room - (1 + t) - stroke / 2;
  const disc = Math.min(r, (ring - stroke / 2 - (1.5 + 1.5 * t) - SOUNDING_EDGE / 2 - (double ? 3.75 : 0)) / (1 + SLIP));
  return disc >= 0.85 * tight.disc ? { disc, ring, stroke, paper: room, tight: false } : tight;
}

/** A marker near a sounding note: where it is, how far it reaches, and whether it sounds too. */
export interface Neighbor {
  x: number;
  y: number;
  reach: number;
  sounding: boolean;
}

/**
 * The room a sounding note of radius `r` at `at` has: as much as it is drawn with where nothing is near, less what
 * a marker near it takes and 2 px of paper, half the space to another sounding note, and never less than half the
 * space between the strings, which every other marker keeps to. Something at the same place (the note it lands on)
 * is under or over it, not beside it. Where the strings are closer than the usual least, half the space (J78).
 */
export function soundingRoom(at: Point, r: number, spacing: number, others: readonly Neighbor[]): number {
  if (spacing < SPACING_USUAL) return markerLimit(spacing);
  let room = r + 16;
  for (const o of others) {
    const d = Math.hypot(o.x - at.x, o.y - at.y);
    if (d < 1) continue;
    room = Math.min(room, o.sounding ? (d - 2) / 2 : d - o.reach - 2);
  }
  return Math.max(room, markerLimit(spacing));
}

/** A disc already on the neck, in pixels of the drawing. */
export interface Disc {
  x: number;
  y: number;
  r: number;
}

/** Height of a finger badge. */
const BADGE_HEIGHT = 22;

/** How far a finger badge centered at (cx, cy) and w wide is from the nearest part of the disc, less the disc's radius: negative where it covers it. */
const badgeRoom = (cx: number, cy: number, w: number, d: Disc): number =>
  Math.hypot(Math.min(Math.max(d.x, cx - w / 2), cx + w / 2) - d.x, Math.min(Math.max(d.y, cy - BADGE_HEIGHT / 2), cy + BADGE_HEIGHT / 2) - d.y) - d.r;

/**
 * Where a finger badge (w wide) stands from the marker at `at` (radius `own`), as an offset: at `first` if that is given
 * and covers nothing, else under it and to the left as always, unless it would cover a disc there, the marker's own or a
 * neighbor's; then above, then to the right, then straight out to the side, and each of them again a little further out.
 * The first place that covers nothing; else the one that covers least.
 */
export function badgeOffset(at: Point, own: number, others: readonly Disc[], reach: number, w: number, first?: Point): Point {
  const d = Math.SQRT1_2;
  const ways: Point[] = [
    { x: -d, y: d },
    { x: -d, y: -d },
    { x: d, y: d },
    { x: d, y: -d },
    { x: -1, y: 0 },
    { x: 1, y: 0 },
  ];
  const discs: Disc[] = [{ ...at, r: own }, ...others.filter((o) => Math.abs(o.x - at.x) >= 0.5 || Math.abs(o.y - at.y) >= 0.5)];
  const roomAt = (offset: Point): number => Math.min(...discs.map((o) => badgeRoom(at.x + offset.x, at.y + offset.y, w, o)));
  if (first !== undefined && roomAt(first) >= 0) return { x: fmt(first.x), y: fmt(first.y) };
  let best: Point = first ?? { x: (ways[0] as Point).x * reach, y: (ways[0] as Point).y * reach };
  let least = first === undefined ? Number.NEGATIVE_INFINITY : roomAt(first);
  for (const extra of [0, 5, 10, 15]) {
    for (const way of ways) {
      const offset = { x: way.x * (reach + extra), y: way.y * (reach + extra) };
      const room = roomAt(offset);
      if (room >= 0) return { x: fmt(offset.x), y: fmt(offset.y) };
      if (room > least) {
        least = room;
        best = offset;
      }
    }
  }
  return { x: fmt(best.x), y: fmt(best.y) };
}

/** Largest and smallest size of a bend's amount, in pixels: it moves to where it fits rather than going below the smallest. */
const AMOUNT_PX = { most: 44, least: 24 };
/** Room left between the amount and what is beside it on the string, in pixels. */
const AMOUNT_CLEAR = 7;

/** Where a bend's amount is set, how large, and how much paper is cleared round the letters. */
export interface AmountPlace {
  at: Point;
  px: number;
  clear: number;
}

/**
 * Where a bend's amount (`text`) is set: on the string beside the ghost
 * target, where nothing else is ever drawn, so it covers no label and does not
 * move with the bend. On a horizontal neck that is the side the bend comes
 * from; on a vertical one, where the letters are wider than they are high, the
 * far side. Where the frets are too narrow for that (the whole neck) it leaves
 * the string for the gap between two rows of discs: above the target on a
 * horizontal neck, and on a vertical one beside it, over the next fret wire.
 */
export function amountPlace(neck: NeckVM, box: Box, ghost: Point, origin: Point, text: string): AmountPlace {
  const horizontal = neck.orientation === "horizontal";
  const { context, active } = markerRadii(neck, box);
  const fret = narrowestFret(neck) * (horizontal ? box.w : box.h);
  const spacing = stringSpacing(neck, box);
  const width = CHAR_WIDTH * text.length;
  const ring = durationRadius(active);
  if (!horizontal) {
    const away = ghost.y >= origin.y ? 1 : -1;
    const y = fmt(ghost.y + (away * fret) / 2);
    const px = Math.floor(Math.min(AMOUNT_PX.most, (fret - 2 * context - 2 * AMOUNT_CLEAR) / CAP_HEIGHT));
    if (px >= AMOUNT_PX.least) return { at: { x: ghost.x, y }, px, clear: 5 };
    // Toward the middle of the board, so that it never runs off the side.
    const inward = ghost.x < box.x + box.w / 2 ? 1 : -1;
    return { at: { x: fmt(ghost.x + (inward * spacing) / 2), y }, px: AMOUNT_PX.least, clear: 2 };
  }
  const toOrigin = ghost.x >= origin.x ? -1 : 1;
  const nextDoor = Math.abs(ghost.x - origin.x) < 1.5 * fret;
  const px = Math.floor(Math.min(AMOUNT_PX.most, (fret - context - (nextDoor ? ring : context) - 2 * AMOUNT_CLEAR) / width));
  if (px >= AMOUNT_PX.least) return { at: { x: fmt(ghost.x + toOrigin * (context + AMOUNT_CLEAR + (width * px) / 2)), y: ghost.y }, px, clear: 5 };
  // The sounding note crosses this gap on its way: the amount keeps out of its reach.
  const gapPx = Math.max(AMOUNT_PX.least, Math.floor((spacing - 2 * context - 8) / CAP_HEIGHT));
  const reach = ring + 2 + (width * gapPx) / 2;
  const x = toOrigin < 0 ? Math.max(ghost.x, origin.x + reach) : Math.min(ghost.x, origin.x - reach);
  return { at: { x: fmt(x), y: fmt(ghost.y - spacing / 2) }, px: gapPx, clear: 2 };
}

/** The arrowhead of the pick order: how long it is with room, and the shortest that still reads as a head. */
const PICK_HEAD = { most: 12, least: 7 };
/** Its half width to its length. */
const PICK_HEAD_HALF = 7 / 12;
/** Half the paper drawn round the head, which is kept off the markers too. */
const PICK_HEAD_EDGE = 0.75;

/** How far a point is from a triangle: 0 inside it. */
export function fromTriangle(p: Point, [a, b, c]: readonly [Point, Point, Point]): number {
  const side = (u: Point, v: Point): number => (v.x - u.x) * (p.y - u.y) - (v.y - u.y) * (p.x - u.x);
  const signs = [side(a, b), side(b, c), side(c, a)];
  if (signs.every((s) => s >= 0) || signs.every((s) => s <= 0)) return 0;
  const toSegment = (u: Point, v: Point): number => {
    const [dx, dy] = [v.x - u.x, v.y - u.y];
    const t = clamp(((p.x - u.x) * dx + (p.y - u.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(p.x - u.x - t * dx, p.y - u.y - t * dy);
  };
  return Math.min(toSegment(a, b), toSegment(b, c), toSegment(c, a));
}

/**
 * The arrowhead at the end of the pick order, on the last step `from` one note `to` the other: tip first, at the edge of
 * the last marker. No part of it touches any marker's face (`discs`, with how far each reaches), so it shrinks to the gap
 * it has; `null` where that is too small for a head that can be read, and the numbers give the order.
 */
export function pickHead(from: Point, to: Point, discs: readonly Disc[]): [Point, Point, Point] | null {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  if (len < 1) return null;
  const u = { x: (to.x - from.x) / len, y: (to.y - from.y) / len };
  const on = (d: number, side: number): Point => ({ x: fmt(to.x - u.x * d - u.y * side), y: fmt(to.y - u.y * d + u.x * side) });
  const reachAt = (p: Point): number => Math.max(0, ...discs.filter((d) => Math.hypot(d.x - p.x, d.y - p.y) < 1).map((d) => d.r));
  const tip = reachAt(to) + PICK_HEAD_EDGE + 0.5;
  for (let long = PICK_HEAD.most; long >= PICK_HEAD.least; long -= 0.5) {
    if (tip + long >= len) continue;
    const half = long * PICK_HEAD_HALF;
    const head: [Point, Point, Point] = [on(tip, 0), on(tip + long, half), on(tip + long, -half)];
    if (discs.every((d) => fromTriangle(d, head) >= d.r + PICK_HEAD_EDGE)) return head;
  }
  return null;
}
