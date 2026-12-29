import type { CSSProperties, ReactNode } from "react";
import { useCommands, usePlay } from "../../session";
import { DENSITY, type Density } from "../../design";

/** Bars that fit in one row at stand size; a longer form takes two. */
const ACROSS = 16;

/** What `play.css` gives the cells: 2 px between them, 5 rem for the narrowest where the row is under 45 rem, 2 px over them all, and 14 under for the line and the air round it. */
const BETWEEN = 2;
const NARROW = 45;
const LEAST = 5;
const PAD = 2 + 14;

/** How tall the row of `bars` cells is over the controls, with a mouse or on touch, in a row `width` wide. */
export function formHeight(bars: number, density: Density, rootFont: number, width: number): number {
  const across = width <= NARROW * rootFont ? Math.max(1, Math.floor((width + BETWEEN) / (LEAST * rootFont + BETWEEN))) : Math.ceil(bars / (bars <= ACROSS ? 1 : 2));
  const rows = Math.ceil(bars / across);
  return Math.ceil(rows * ((DENSITY[density].control * rootFont) / 16) + (rows - 1) * BETWEEN + PAD);
}

/** One cell per bar with its chord, the bar being played marked; a tap plays from that bar. Only for pieces with chords and 12 to 32 bars. */
export function FormGrid(): ReactNode {
  const grid = usePlay((s) => s.nowPlaying?.formGrid ?? null);
  const { play } = useCommands();
  if (grid === null) return null;
  return (
    <ol className="play-form" aria-label="Form" style={{ "--across": Math.ceil(grid.cells.length / (grid.cells.length <= ACROSS ? 1 : 2)) } as CSSProperties}>
      {grid.cells.map((cell) => (
        <li key={cell.bar}>
          <button
            type="button"
            className="play-form-cell"
            data-part="form-cell"
            aria-label={`Bar ${String(cell.bar)}, ${cell.chordName}`}
            aria-current={cell.current ? "true" : undefined}
            onClick={() => play.seekBar(cell.bar)}
          >
            <span className="play-form-bar" aria-hidden="true">
              {cell.bar}
            </span>
            {/* A long name is set smaller, so that it is read whole in its cell. */}
            <span className="play-form-chord" data-long={cell.chordName.length > 4 ? "" : undefined} aria-hidden="true">
              {cell.chordName}
            </span>
          </button>
        </li>
      ))}
    </ol>
  );
}
