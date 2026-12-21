import type { TabRibbonVM, Tick } from "@gt/contracts";
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useReducedMotion } from "../neck";
import { barAt, barsInSight, LEAD, LINE_GAP, lineY, nearestStop, pagePlace, pageWidth, ribbonHeight, stepStop, stopName, stretchAt, stopsOf, type RibbonForm, type RibbonSpan } from "./ribbonLayout";
import { RibbonPage } from "./RibbonPage";
import { round } from "./type";

/**
 * The tab, in proportional time: equal times are equally wide. Put it inside an
 * element of class `op`.
 *
 * The page is drawn once per window and then only moved, so keep `ribbon.bars`
 * and `ribbon.glyphs` the same arrays while the window and the loop hold, and
 * pass a new `playheadX` each frame. For the page to run off both sides of the
 * ribbon the window has to go further than what is shown: from the bar before
 * the one being played to two bars after it. It must begin and end on bar lines.
 */
export interface TabRibbonProps {
  ribbon: TabRibbonVM;
  /** The ticks `ribbon` was built for. */
  span: RibbonSpan;
  /** Pixels across. The height follows from the number of strings: `ribbonHeight`. */
  width: number;
  /** Accessible name. */
  title?: string;
  form?: RibbonForm;
  /** Drawn this many times larger (or smaller) as a whole; `width` is in its own pixels, before the scale. */
  scale?: number;
  /** Ticks across the width, two bars of four beats unless given (one in the compact form). Not used by the still form. */
  ticksInView?: number;
  /** Overrides the `prefers-reduced-motion` setting. */
  reducedMotion?: boolean | undefined;
  /**
   * The exact loop, as the transport has it. The view-model only draws the part
   * of it on the page; the handles need its real ends.
   */
  loop?: LoopTicks | null | undefined;
  /** Bars in the whole piece, played out as `RibbonBar.index` counts them. With it the Position slider covers the piece and not only the page. */
  barCount?: number | undefined;
  /**
   * A bar that is not on the page was chosen to play from, by its
   * `RibbonBar.index`; the ribbon does not know its tick. Left out, the
   * Position slider stops at the ends of the page.
   */
  onSeekBar?: ((index: number) => void) | undefined;
  /** A note or bar line was chosen to play from. */
  onSeek?: ((tick: Tick) => void) | undefined;
  /** A loop was drawn, or one of its ends moved. Only the full form asks for one. */
  onLoop?: ((fromTick: Tick, toTick: Tick) => void) | undefined;
}

/** A press that moves less than this is a tap. */
const TAP_PX = 8;
/** Side of a handle, and of the smallest thing to touch. */
const TARGET = 44;

type LoopEnd = "start" | "end";
export interface LoopTicks {
  fromTick: Tick;
  toTick: Tick;
}

/** What the pointer is doing: drawing a loop from a stop on, or moving one end of the one there is; and the loop so far. */
type Drag = { pointer: number; downX: number; draft?: LoopTicks } & ({ first: number } | { end: LoopEnd; grab: number });

export function TabRibbon({ ribbon, span, width, title = "Tab", form = "full", scale = 1, ticksInView, reducedMotion, loop, barCount, onSeekBar, onSeek, onLoop }: TabRibbonProps): ReactNode {
  const paged = useReducedMotion(reducedMotion);
  const { bars, glyphs, lines, playheadX } = ribbon;
  const wide = pageWidth(span, width, form, ticksInView);
  const place = pagePlace(ribbon, width, wide, form, paged);
  const height = ribbonHeight(lines);
  const seen = form === "still" ? null : barsInSight(bars, place.page, wide, width);
  const { startTick, endTick } = span;
  const stops = useMemo(() => stopsOf(bars, { startTick, endTick }), [bars, startTick, endTick]);

  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The loop being drawn or changed, until the pointer is let go. */
  const [draft, setDraft] = useState<LoopTicks | null>(null);
  const still = form === "still";
  const loops = form === "full" && onLoop !== undefined;
  const live = !still && (loops || onSeek !== undefined);
  const ends = draft ?? loop ?? null;

  /** Pixels of the ribbon's own from its left edge to a place in the window: the ribbon may be drawn at a scale. */
  const local = (clientX: number): number => {
    const box = host.current?.getBoundingClientRect();
    if (box === undefined) return clientX;
    return (clientX - box.left) * (box.width > 0 ? width / box.width : 1);
  };
  /** The place on the page (0 to 1) under a point of the ribbon's own, as the page is now. */
  const under = (x: number): number => (x - place.page) / wide;

  const down = (e: PointerEvent, what: { first: number } | { end: LoopEnd; grab: number }): void => {
    if (e.button !== 0 || drag.current !== null || stops.length < 2) return;
    host.current?.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, downX: e.clientX, ...what };
  };
  const move = (e: PointerEvent): void => {
    const d = drag.current;
    if (d === null || d.pointer !== e.pointerId || !loops || (d.draft === undefined && Math.abs(e.clientX - d.downX) < TAP_PX)) return;
    let next: LoopTicks | null = null;
    if ("first" in d) {
      const here = stretchAt(stops, under(local(e.clientX) + LEAD));
      const [from, to] = [stops[Math.min(d.first, here)], stops[Math.max(d.first, here) + 1]];
      if (from !== undefined && to !== undefined) next = { fromTick: from.tick, toTick: to.tick };
    } else {
      const to = nearestStop(stops, under(local(e.clientX) + d.grab + LEAD));
      if (to !== undefined) next = withEnd(d.draft ?? loop ?? null, d.end, to.tick);
    }
    if (next === null) return;
    d.draft = next;
    setDraft(next);
  };
  const up = (e: PointerEvent): void => {
    const d = drag.current;
    if (d === null || d.pointer !== e.pointerId) return;
    drag.current = null;
    setDraft(null);
    if (e.type === "pointercancel") return;
    if (d.draft !== undefined) onLoop?.(d.draft.fromTick, d.draft.toTick);
    else if ("first" in d && Math.abs(e.clientX - d.downX) < TAP_PX) {
      const stop = nearestStop(stops, under(local(e.clientX)));
      if (stop !== undefined) onSeek?.(stop.tick);
    }
  };

  /** Arrow keys on a loop end: left and right by a note, up and down by a bar. */
  const nudge = (end: LoopEnd, e: KeyboardEvent): void => {
    const step = { ArrowLeft: [-1, "note"], ArrowRight: [1, "note"], ArrowDown: [-1, "bar"], ArrowUp: [1, "bar"] } as const;
    const [direction, by] = step[e.key as keyof typeof step] ?? [];
    if (direction === undefined || by === undefined || loop === null || loop === undefined || held(e)) return;
    // The ribbon's own keys: they must not also change the tempo or step through the piece.
    e.preventDefault();
    e.stopPropagation();
    const to = stepStop(stops, end === "start" ? loop.fromTick : loop.toTick, direction, by);
    const next = to === undefined ? null : withEnd(loop, end, to.tick);
    if (next !== null) onLoop?.(next.fromTick, next.toTick);
  };

  const now = barAt(bars, playheadX);
  const [firstBar, lastBar] = [bars[0]?.index ?? 0, bars[bars.length - 1]?.index ?? 0];
  /** Bars the Position slider goes through, the last one's `index`. Only those of the page when the length of the piece is not known. */
  const pieceEnd = barCount === undefined ? lastBar : Math.max(barCount - 1, lastBar);
  /** Keys on the playhead: by a bar or four, or to either end of the piece; always to a first beat. */
  const seekBar = (e: KeyboardEvent): void => {
    if (now === undefined || held(e)) return;
    const { index } = now;
    const step = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, PageDown: index - 4, PageUp: index + 4, Home: 0, End: pieceEnd }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    if (step > pieceEnd && index === pieceEnd) return;
    const [from, to] = onSeekBar === undefined ? [firstBar, lastBar] : [0, pieceEnd];
    const target = Math.min(to, Math.max(from, step));
    const bar = bars.find((b) => b.index === target);
    if (bar === undefined) return onSeekBar?.(target);
    const stop = nearestStop(stops, bar.x0);
    if (stop !== undefined) onSeek?.(stop.tick);
  };

  const xOf = (tick: Tick): number => (tick - startTick) / (endTick - startTick);
  /** The part of the loop that is on the page. */
  const drawn = draft === null ? ribbon.loop : { x1: Math.max(0, xOf(draft.fromTick)), x2: Math.min(1, xOf(draft.toTick)) };

  const handle = (end: LoopEnd, tick: Tick): ReactNode => {
    const x = xOf(tick);
    const stop = nearestStop(stops, x);
    if (stop === undefined) return null;
    const line = place.page + x * wide - LEAD;
    // An end that has run off the ribbon waits at the edge, so that it can always be reached; the two never cover each other there.
    const room: [number, number] = end === "start" ? [0, width - 2 * TARGET] : [TARGET, width - TARGET];
    const left = Math.min(room[1], Math.max(room[0], line - TARGET));
    const away = tick < startTick ? `before bar ${stop.bar}` : tick > endTick ? `after bar ${stop.bar - 1}` : null;
    return (
      <div
        className="op-ribbon-handle"
        role="slider"
        tabIndex={0}
        aria-label={end === "start" ? "Loop start" : "Loop end"}
        aria-valuemin={0}
        aria-valuemax={Math.max(endTick, tick)}
        aria-valuenow={tick}
        aria-valuetext={away ?? stopName(stop, end)}
        style={{ transform: `translateX(${round(left)}px)` }}
        onKeyDown={(e) => nudge(end, e)}
        onPointerDown={(e) => {
          e.stopPropagation();
          down(e, { end, grab: left + TARGET - local(e.clientX) });
        }}
      >
        <span aria-hidden="true">{end === "start" ? "A" : "B"}</span>
      </div>
    );
  };

  return (
    <div
      ref={host}
      className={`op-ribbon${live ? " op-ribbon-live" : ""}`}
      data-form={form}
      style={scale === 1 ? { width, height } : { width, height, zoom: scale }}
      {...(live ? { onPointerDown: (e: PointerEvent) => down(e, { first: stretchAt(stops, under(local(e.clientX) + LEAD)) }), onPointerMove: move, onPointerUp: up, onPointerCancel: up } : {})}
    >
      <div className="op-ribbon-page" data-part="page" style={{ transform: `translate3d(${round(place.page)}px, 0, 0)` }}>
        {drawn === null || drawn.x2 <= drawn.x1 ? null : (
          <LoopRegion x1={drawn.x1} x2={drawn.x2} starts={ends === null || ends.fromTick >= startTick} stops={ends === null || ends.toTick <= endTick} wide={wide} lines={lines} />
        )}
        <RibbonPage lines={lines} bars={bars} glyphs={glyphs} wide={wide} title={title} firstSeen={seen?.first} lastSeen={seen?.last} />
      </div>
      {still ? null : <div className="op-ribbon-playhead" data-part="playhead" aria-hidden="true" style={{ transform: `translateX(${round(place.playhead)}px)` }} />}
      {still || onSeek === undefined || now === undefined ? null : (
        <div
          className="op-ribbon-seek"
          role="slider"
          tabIndex={0}
          aria-label="Position"
          aria-valuemin={barCount === undefined ? firstBar + 1 : 1}
          aria-valuemax={pieceEnd + 1}
          aria-valuenow={now.index + 1}
          aria-valuetext={`bar ${now.index + 1}${barCount === undefined ? "" : ` of ${pieceEnd + 1}`}`}
          style={{ transform: `translateX(${round(place.playhead - TARGET / 2)}px)` }}
          onKeyDown={seekBar}
        />
      )}
      {loops && ends !== null ? (
        <>
          {handle("start", ends.fromTick)}
          {handle("end", ends.toTick)}
        </>
      ) : null}
    </div>
  );
}

/** A key pressed with a modifier belongs to the browser or to a screen reader. */
const held = (e: KeyboardEvent): boolean => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;

/** `loop` with one end moved to `tick`, or null when that would leave nothing in it. */
function withEnd(loop: LoopTicks | null, end: LoopEnd, tick: Tick): LoopTicks | null {
  if (loop === null) return null;
  const next = end === "start" ? { ...loop, fromTick: tick } : { ...loop, toTick: tick };
  return next.fromTick < next.toTick ? next : null;
}

interface LoopRegionProps {
  x1: number;
  x2: number;
  /** Whether the loop starts and stops on this page, or goes on past it. */
  starts: boolean;
  stops: boolean;
  wide: number;
  lines: number;
}

/** The loop on the page: a band along the bar numbers, and repeat signs where it starts and stops. */
function LoopRegion({ x1, x2, starts, stops, wide, lines }: LoopRegionProps): ReactNode {
  const w = round((x2 - x1) * wide);
  const middle = (lineY(1) + lineY(lines)) / 2;
  const sign = (which: LoopEnd, dotsAt: number): ReactNode => (
    <div data-part={`loop-${which}`}>
      <span className="op-ribbon-repeat" style={which === "start" ? { left: 0 } : { right: 0 }} />
      {[-1, 1].map((side) => (
        <span key={side} className="op-ribbon-dot" style={{ left: dotsAt - 3, top: round(middle + side * LINE_GAP - 3) }} />
      ))}
    </div>
  );
  return (
    <div className="op-ribbon-loop" data-part="loop" aria-hidden="true" style={{ left: round(x1 * wide - LEAD), width: w, height: lineY(lines) }}>
      {starts ? sign("start", 9) : null}
      {stops ? sign("end", w - 10) : null}
    </div>
  );
}
