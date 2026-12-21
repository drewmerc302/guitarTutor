import type { MarkerVM, NeckVM } from "@gt/contracts";
import type { Box, Size } from "../reference/geometry";

/**
 * The neck as a grid for the keyboard and assistive technology (04 section 8):
 * a row for every string, a cell for every fret in view. This file holds what
 * needs no drawing: which cells there are, where they are, and where an arrow
 * key goes from one.
 */

/** A place on the neck. Fret 0 is the open string. */
export interface GridCell {
  string: number;
  fret: number;
}

/** A cell with the rectangle it answers a touch in, and its centre, in pixels of the drawing. */
export interface GridPlace extends GridCell {
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

/** What the grid does for the screen that uses it. */
export interface NeckGridOptions {
  /** A position was tapped, or Enter or Space was pressed on it. */
  onPlay(string: number, fret: number): void;
  /** Places the player has put down (a chord being built): each is framed on the neck. */
  picked?: readonly GridCell[] | undefined;
}

export interface GridRow {
  string: number;
  /** In order of fret, lowest first. */
  cells: readonly GridPlace[];
}

/** The frets of the columns, lowest first: the open strings come first when the nut is in view or a note sits on one. */
export function gridFrets(_neck: NeckVM, _markers: readonly { fret: number }[]): number[] {
  return [];
}

/** Every cell of `frets` on every string, the way the drawing places it. */
export function gridLayout(_neck: NeckVM, _box: Box, _size: Size, _frets: readonly number[]): GridRow[] {
  return [];
}

/**
 * Where an arrow key goes from `at`: the neighbour on that side of the screen.
 * Home and End go to the lowest and highest fret of the string. `null` when
 * there is nothing further that way, `undefined` for a key that is not for
 * moving.
 */
export function moveInGrid(_neck: NeckVM, _frets: readonly number[], _at: GridCell, _key: string): GridCell | null | undefined {
  return undefined;
}

/** Where the keyboard starts: the root in view, else the first note, else the first string at the first fret. */
export function startCell(_rows: readonly GridRow[], _markers: readonly MarkerVM[]): GridCell {
  return { string: 0, fret: 0 };
}

/** What a position is called: its note's own name, else the place. */
export function cellName(_cell: GridCell, _marker: MarkerVM | undefined, _lens?: string): string {
  return "";
}
