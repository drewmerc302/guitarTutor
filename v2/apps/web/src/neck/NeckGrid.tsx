import type { MarkerVM, NeckVM } from "@gt/contracts";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { color } from "../design";
import { fmt, type Box, type Size } from "../reference/geometry";
import { cellName, gridFrets, gridLayout, moveInGrid, startCell, type GridCell, type GridPlace, type NeckGridOptions } from "./grid";
import { markerRadii } from "./layout";
import type { NeckOverlay } from "./look";
import { overlayWords } from "./names";

interface NeckGridProps {
  neck: NeckVM;
  box: Box;
  size: Size;
  markers: readonly MarkerVM[];
  grid: NeckGridOptions;
  overlay: NeckOverlay | undefined;
}

const same = (a: GridCell | null, b: GridCell): boolean => a !== null && a.string === b.string && a.fret === b.fret;
const cellKey = (c: GridCell): string => `${c.string}:${c.fret}`;

/**
 * The neck for the keyboard and assistive technology (04 section 8): one tab
 * stop, a row for every string, a cell for every fret in view. It sits over the
 * drawing and is what a tap or a press lands on; the markers beneath are only
 * drawn. Arrows move by string and fret, Home and End go to the ends of the
 * string, Enter or Space plays.
 */
export function NeckGrid({ neck, box, size, markers, grid, overlay }: NeckGridProps): ReactNode {
  const frets = useMemo(() => gridFrets(neck, markers), [neck, markers]);
  const rows = useMemo(() => gridLayout(neck, box, size, frets), [neck, box, size, frets]);
  const radius = markerRadii(neck, box).context;
  /** What stands on each place; a note that is in view beats one that is fading. */
  const onCell = useMemo(() => {
    const found = new Map<string, MarkerVM>();
    for (const m of markers) {
      const had = found.get(cellKey(m));
      if (had === undefined || (had.tier === "dimmed" && m.tier !== "dimmed")) found.set(cellKey(m), m);
    }
    return found;
  }, [markers]);
  const start = useMemo(() => startCell(rows, markers), [rows, markers]);

  const [at, setAt] = useState<GridCell | null>(null);
  const [marked, setMarked] = useState(false);
  const host = useRef<SVGGElement>(null);
  const places = useMemo(() => new Map(rows.flatMap((r) => r.cells).map((c) => [cellKey(c), c] as const)), [rows]);
  // Where the one tab stop is: where it was left, unless that place has gone from the view.
  const current: GridCell = at !== null && places.has(cellKey(at)) ? at : start;

  const focus = (to: GridCell): void => {
    setAt(to);
    host.current?.querySelector<SVGElement>(`[data-cell="${cellKey(to)}"]`)?.focus();
  };

  const onKeyDown = (cell: GridCell) => (e: KeyboardEvent<SVGElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) grid.onPlay(cell.string, cell.fret);
      return;
    }
    const to = moveInGrid(neck, frets, cell, e.key);
    if (to === undefined) return;
    e.preventDefault();
    if (to !== null) focus(to);
  };

  const focused = marked ? (places.get(cellKey(current)) ?? null) : null;
  const picked = (grid.picked ?? []).map((c) => places.get(cellKey(c))).filter((c): c is GridPlace => c !== undefined);

  return (
    <>
      <g ref={host} role="grid" aria-label="Notes on the neck" onFocus={(e) => setMarked(e.target instanceof Element && e.target.matches(":focus-visible"))} onBlur={() => setMarked(false)}>
        {rows.map((row) => (
          <g key={row.string} role="row" aria-label={`String ${row.string}`}>
            {row.cells.map((c) => {
              const marker = onCell.get(cellKey(c));
              const membership = marker === undefined ? undefined : overlay?.membership[marker.key];
              const name = cellName(c, marker, membership === undefined || overlay === undefined ? undefined : overlayWords(membership, overlay.names));
              return (
                <rect
                  key={c.fret}
                  role="gridcell"
                  aria-label={name}
                  data-cell={cellKey(c)}
                  tabIndex={same(current, c) ? 0 : -1}
                  x={c.x}
                  y={c.y}
                  width={c.width}
                  height={c.height}
                  fill="none"
                  pointerEvents="all"
                  style={{ cursor: "pointer", outline: "none" }}
                  onClick={() => grid.onPlay(c.string, c.fret)}
                  onFocus={() => setAt(c)}
                  onKeyDown={onKeyDown(c)}
                />
              );
            })}
          </g>
        ))}
      </g>
      {picked.map((c) => (
        <Picked key={cellKey(c)} at={c} r={radius + 7} bare={!onCell.has(cellKey(c))} />
      ))}
      {focused === null ? null : <Focus at={focused} r={radius + 10} />}
    </>
  );
}

/** A note the player has put down: a square frame round the marker, with a dot where there is no marker. */
function Picked({ at, r, bare }: { at: GridPlace; r: number; bare: boolean }): ReactNode {
  const d = fmt(r);
  return (
    <g data-part="picked" aria-hidden="true" pointerEvents="none" transform={`translate(${at.cx} ${at.cy})`}>
      <rect x={-d} y={-d} width={2 * d} height={2 * d} fill="none" stroke={color.paper} strokeWidth={9} />
      <rect x={-d} y={-d} width={2 * d} height={2 * d} fill="none" stroke={color.ink} strokeWidth={4} />
      {bare ? <circle r={9} fill={color.ink} stroke={color.paper} strokeWidth={3} /> : null}
    </g>
  );
}

/** Where the keyboard is: the four corners of a square, in ink with a halo of paper so that it shows on any print. */
function Focus({ at, r }: { at: GridPlace; r: number }): ReactNode {
  const d = fmt(r);
  const arm = fmt(Math.max(10, r * 0.6));
  const path = `M${-d},${-d + arm} V${-d} H${-d + arm} M${d - arm},${-d} H${d} V${-d + arm} M${d},${d - arm} V${d} H${d - arm} M${-d + arm},${d} H${-d} V${d - arm}`;
  return (
    <g data-part="focus" aria-hidden="true" pointerEvents="none" transform={`translate(${at.cx} ${at.cy})`}>
      <path d={path} fill="none" stroke={color.paper} strokeWidth={11} strokeLinecap="square" />
      <path d={path} fill="none" stroke={color.ink} strokeWidth={5} strokeLinecap="square" />
    </g>
  );
}
