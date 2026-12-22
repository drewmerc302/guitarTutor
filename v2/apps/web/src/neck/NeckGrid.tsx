import type { MarkerVM, NeckVM } from "@gt/contracts";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { color } from "../design";
import { fmt, type Box, type Size } from "../reference/geometry";
import { cellName, edgePush, fretStep, gridFrets, gridLayout, moveInGrid, panTarget, startCell, type GridCell, type GridPlace, type NeckGridOptions } from "./grid";
import { markerRadii, ringRadius, stringSpacing } from "./layout";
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

/** How far a pointer has to travel before it is a drag and no longer a tap, in pixels of the screen. */
const DRAG_FROM = 8;

/** A drag of the neck in progress. */
interface Drag {
  pointer: number;
  x: number;
  y: number;
  /** The first fret in view when it began: the neck follows the finger from there. */
  from: number;
  moved: boolean;
  last: number;
}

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
  const spacing = stringSpacing(neck, box);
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

  // A key pushed past the last fret in view slides the window; the keyboard goes on to the fret that came into view once it is there.
  const arriving = useRef<GridCell | null>(null);
  useEffect(() => {
    const to = arriving.current;
    if (to === null || !places.has(cellKey(to))) return;
    arriving.current = null;
    focus(to);
  });

  const pan = grid.pan;
  const horizontal = neck.orientation === "horizontal";
  const drag = useRef<Drag | null>(null);
  /** A drag ends with a click on whatever is under the finger: it is not a tap. */
  const swallow = useRef(false);
  const onDown = (e: PointerEvent<SVGGElement>): void => {
    swallow.current = false;
    if (pan === undefined || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    // Upright on a touch screen the page scrolls along the neck, so only the strip of fret numbers beside it is for dragging.
    if (e.pointerType === "touch" && !horizontal && !(e.target instanceof Element && e.target.matches("[data-part=pan-strip]"))) return;
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, from: pan.loFret, moved: false, last: pan.loFret };
  };
  const onMove = (e: PointerEvent<SVGGElement>): void => {
    const d = drag.current;
    if (pan === undefined || d === null || d.pointer !== e.pointerId) return;
    const along = horizontal ? e.clientX - d.x : e.clientY - d.y;
    if (!d.moved && Math.abs(along) < DRAG_FROM) return;
    if (!d.moved) {
      d.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    // Pixels of the screen to pixels of the drawing, then to frets.
    const scale = (e.currentTarget.ownerSVGElement?.getBoundingClientRect().width ?? size.width) / size.width;
    const fretPx = (horizontal ? box.w : box.h) / Math.max(1, neck.frets.hiFret - neck.frets.loFret + 1);
    const width = neck.frets.hiFret - neck.frets.loFret;
    const to = Math.min(Math.max(0, pan.maxFret - width), panTarget(neck, d.from, along / (scale || 1), fretPx));
    if (to !== d.last) {
      d.last = to;
      pan.onPan(to);
    }
  };
  const onUp = (e: PointerEvent<SVGGElement>): void => {
    const d = drag.current;
    if (d === null || d.pointer !== e.pointerId) return;
    drag.current = null;
    if (d.moved) swallow.current = true;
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
    if (to !== null) {
      focus(to);
      return;
    }
    const push = pan === undefined ? null : edgePush(neck, frets, cell, e.key, pan.maxFret);
    if (push !== null && pan !== undefined) {
      arriving.current = push.cell;
      pan.onPan(push.loFret);
    } else if (pan !== undefined) {
      // Past the last fret there is nowhere to go: the keyboard says so, as the buttons do.
      const step = fretStep(neck, e.key);
      if (step !== 0) pan.onEnd?.(step > 0 ? "high" : "low");
    }
  };

  const isPicked = (c: GridCell): boolean => (grid.picked ?? []).some((p) => p.string === c.string && p.fret === c.fret);
  const focused = marked ? (places.get(cellKey(current)) ?? null) : null;
  const picked = (grid.picked ?? []).map((c) => places.get(cellKey(c))).filter((c): c is GridPlace => c !== undefined);

  return (
    <>
      <g data-part="pan-host" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {pan === undefined ? null : <rect data-part="pan" x={0} y={0} width={size.width} height={size.height} fill="none" pointerEvents="all" />}
        {pan === undefined || horizontal ? null : <rect data-part="pan-strip" x={fmt(box.x + box.w)} y={0} width={fmt(Math.max(0, size.width - box.x - box.w))} height={size.height} fill="none" pointerEvents="all" style={{ touchAction: "none" }} />}
        <g ref={host} role="grid" aria-label={grid.picked === undefined ? "Notes on the neck" : "Notes on the neck. Press a chosen note again to take it away."} aria-multiselectable={grid.picked === undefined ? undefined : true} onFocus={(e) => setMarked(e.target instanceof Element && e.target.matches(":focus-visible"))} onBlur={() => setMarked(false)}>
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
                    aria-selected={grid.picked === undefined ? undefined : isPicked(c)}
                    data-cell={cellKey(c)}
                    tabIndex={same(current, c) ? 0 : -1}
                    x={c.x}
                    y={c.y}
                    width={c.width}
                    height={c.height}
                    fill="none"
                    pointerEvents="all"
                    style={{ cursor: "pointer", outline: "none" }}
                    onClick={() => {
                      if (swallow.current) swallow.current = false;
                      else grid.onPlay(c.string, c.fret);
                    }}
                    onFocus={() => setAt(c)}
                    onKeyDown={onKeyDown(c)}
                  />
                );
              })}
            </g>
          ))}
        </g>
      </g>
      {picked.map((c) => (
        <Picked key={cellKey(c)} at={c} r={ringRadius(radius, spacing, 7)} bare={!onCell.has(cellKey(c))} />
      ))}
      {focused === null ? null : <Focus at={focused} r={ringRadius(radius, spacing, 10)} />}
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
