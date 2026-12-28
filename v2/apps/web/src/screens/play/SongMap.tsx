import { memo, useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { DENSITY, type Density } from "../../design";
import { useCommands, usePlay } from "../../session";
import { useMeasure } from "./measure";

/** Pixels: the present bar's block, which stands this much over and under the strip; the strip itself; the paper under the numbers. */
const BLOCK = 30;
const STRIP = 22;
const FOOT = 4;
/** A bar narrower than this has no gap beside it, so that a long song reads as solid runs. */
const GAPPED = 6;
/** The present bar's block is never narrower. */
const NOW = 8;
/** The width of one figure of the numbers, as a share of their size. */
const FIGURE = 0.6;

/** How tall the map is, numbers included: more than a control of the density, so that it is as easy to hit. */
export function mapHeight(density: Density, rootFont: number): number {
  const { control, text } = DENSITY[density];
  const k = rootFont / 16;
  return Math.ceil(Math.max(control * k, BLOCK + 1.2 * text * k + FOOT));
}

/** The bar, from 1, under `x` pixels of a strip `width` wide with `count` bars; off either end, the end. */
export function barAtPlace(x: number, width: number, count: number): number {
  if (width <= 0) return 1;
  return Math.min(count, Math.max(1, Math.floor((x / width) * count) + 1));
}

/**
 * The bar numbers under the strip: 1, then every 10, or every 20, 50 or 100 where those would crowd; a multiple that
 * would reach past the end of the strip is left out. `figure` is the width of one figure in pixels.
 */
export function mapNumbers(count: number, width: number, figure: number): number[] {
  const step = [10, 20, 50].find((s) => (s * width) / count >= 5 * figure) ?? 100;
  const out = [1];
  for (let n = step; n <= count; n += step) {
    if (((n - 0.5) * width) / count + (String(n).length * figure) / 2 <= width) out.push(n);
  }
  return out;
}

/** The strip: drawn once for a piece at a width. */
const Strip = memo(function Strip({ notes, width }: { notes: readonly boolean[]; width: number }): ReactNode {
  const wide = width / notes.length;
  const gap = wide >= GAPPED ? 1 : 0;
  const blocks: ReactNode[] = [];
  // Without gaps, neighbors of a shade are one block, so that no seam shows between them.
  for (let from = 0, to = 1; from < notes.length; from = to, to = from + 1) {
    if (gap === 0) while (to < notes.length && notes[to] === notes[from]) to++;
    blocks.push(<rect key={from} className="play-map-bar" data-notes={notes[from] === true ? "" : undefined} x={from * wide} y={0} width={(to - from) * wide - (to < notes.length ? gap : 0)} height={STRIP} />);
  }
  return (
    <svg width={width} height={STRIP} aria-hidden="true">
      {blocks}
    </svg>
  );
});

/**
 * The whole song, a block a bar (dark where the track has notes), over the row of controls. A press or a drag goes to a
 * bar, once, when it is let go; for a keyboard it is a slider with the keys of the tab's Position. It reads only the slow
 * state: while the piece plays nothing but the present bar's block moves.
 */
export function SongMap({ height }: { height: number }): ReactNode {
  const notes = usePlay((s) => s.songMap?.notes);
  const bar = usePlay((s) => s.transport?.bar ?? 1);
  const from = usePlay((s) => s.transport?.loop?.fromBar);
  const to = usePlay((s) => s.transport?.loop?.toBar);
  const { play } = useCommands();
  const [ref, size] = useMeasure<HTMLDivElement>({ width: 1180, height: 0 });
  /** Where the pointer is along the map, over it or holding it. */
  const [at, setAt] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  // Escape lets go without going.
  useEffect(() => {
    if (held === null) return undefined;
    const key = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setHeld(null);
      setAt(null);
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [held]);
  if (notes === undefined || notes.length === 0) return null;
  const count = notes.length;
  const width = size.width;
  const wide = width / count;
  const figure = FIGURE * ((ref.current === null ? 0 : parseFloat(getComputedStyle(ref.current).fontSize)) || 14);
  const place = (e: PointerEvent<HTMLDivElement>): number => e.clientX - e.currentTarget.getBoundingClientRect().left;
  const nowWide = Math.max(NOW, wide);
  const nowLeft = Math.min(width - nowWide, Math.max(0, (bar - 0.5) * wide - nowWide / 2));
  const keys = (e: KeyboardEvent): void => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const next = { ArrowLeft: bar - 1, ArrowDown: bar - 1, ArrowRight: bar + 1, ArrowUp: bar + 1, PageDown: bar - 4, PageUp: bar + 4, Home: 1, End: count }[e.key];
    if (next === undefined) return;
    // Its own keys: they must not also change the speed.
    e.preventDefault();
    e.stopPropagation();
    const target = Math.min(count, Math.max(1, next));
    if (target !== bar) play.seekBar(target);
  };
  const shown = held ?? at;
  return (
    <div
      ref={ref}
      className="play-map"
      role="slider"
      tabIndex={0}
      aria-label="Song map"
      aria-valuemin={1}
      aria-valuemax={count}
      aria-valuenow={bar}
      aria-valuetext={`bar ${String(bar)} of ${String(count)}`}
      style={{ height }}
      onKeyDown={keys}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setHeld(place(e));
      }}
      onPointerMove={(e) => {
        const x = place(e);
        if (held !== null) setHeld(x);
        else if (e.pointerType === "mouse" && e.buttons === 0) setAt(x);
      }}
      onPointerUp={(e) => {
        if (held === null) return;
        play.seekBar(barAtPlace(place(e), width, count));
        setHeld(null);
        setAt(e.pointerType === "mouse" ? place(e) : null);
      }}
      onPointerCancel={() => {
        setHeld(null);
        setAt(null);
      }}
      onPointerLeave={() => setAt(null)}
    >
      <Strip notes={notes} width={width} />
      <div className="play-map-now" data-part="map-now" style={{ left: nowLeft, width: nowWide }} />
      {from === undefined || to === undefined ? null : <div className="play-map-loop" data-part="map-loop" style={{ left: (from - 1) * wide, width: (to - from + 1) * wide }} />}
      {mapNumbers(count, width, figure).map((n) => (
        <span key={n} className="play-map-number" aria-hidden="true" style={n === 1 ? { left: 0 } : { left: (n - 0.5) * wide, transform: "translateX(-50%)" }}>
          {n}
        </span>
      ))}
      {shown === null ? null : (
        <span className="play-map-label" aria-hidden="true" style={{ left: `clamp(2.5rem, ${String(shown)}px, calc(100% - 2.5rem))` }}>
          {`Bar ${String(barAtPlace(shown, width, count))}`}
        </span>
      )}
    </div>
  );
}
