import type { TabRibbonVM, Tick } from "@gt/contracts";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useReducedMotion } from "../neck";
import { barAt, barsInSight, both, draggedBarLine, endBar, endRange, endValue, keyedEnd, LEAD, LINE_GAP, lineY, movedEnd, nearestStop, tapStop, NO_NEEDS, NO_TRIM, pagePlace, pageWidth, ribbonNeeds, ribbonTrim, sameNeeds, stopsOf, ribbonHeight, trimmedHeight, type LoopBars, type LoopEnd, type RibbonForm, type RibbonNeeds, type RibbonSpan, type RibbonTrim } from "./ribbonLayout";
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
  /** The share of the width the playhead stands at (0.3 unless given). */
  playheadAt?: number | undefined;
  /**
   * Trimmed to what the bars on the page hold (CX-05, for a short window): the row over the staff goes where no mark is
   * written there, and the foot where nothing is written under the last line. Its digits and lines are never touched;
   * the height is `trimmedHeight`, not `ribbonHeight`. Once a mark needed room it keeps it until `piece` changes.
   */
  trimmed?: boolean | undefined;
  /** What the room is kept for: the trim is read again from nothing when it changes. */
  piece?: string | undefined;
  /** Told whenever the trim changes. */
  onTrim?: ((trim: RibbonTrim) => void) | undefined;
  /** The page is played over and over: after its end comes its start again, faded, so that it can be read ahead. */
  again?: boolean;
  /** Overrides the `prefers-reduced-motion` setting. */
  reducedMotion?: boolean | undefined;
  /**
   * The loop, as the transport has it, in whole bars. The view-model only draws
   * the part of it on the page; the two ends need their real bars.
   */
  loop?: LoopBars | null | undefined;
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
  /**
   * One of the two ends of the loop was moved, to a bar line: the bars it holds now, from 1, both included. Only the full form asks for it, and it is
   * only asked for a loop that is already there; the tab itself never makes or resizes one.
   */
  onLoop?: ((fromBar: number, toBar: number) => void) | undefined;
}

/** Where the playhead starts and how far it stops short of the foot, in the pixels of the whole tab; a trimmed tab takes what it leaves off from them, and the playhead starts under the bar numbers where they have been moved down into its way. */
const PLAYHEAD_TOP = 26;
const PLAYHEAD_FOOT = 4;
/** Under the last line, what a point of the playhead needs to stand clear of the fret numbers there. */
const POINT_ROOM = 21;
/** A press that moves less than this is a tap. */
const TAP_PX = 8;
/** Side of the smallest thing to touch, in pixels of the window. */
const TARGET = 44;
/** Side of a loop end, which is held and dragged, in pixels of the window. */
const HANDLE = 48;
/** A drag of an end this close to a side of the tab, in pixels of the window, asks for what is beyond it. */
const DRAG_EDGE = 24;
/** How far a fade goes past the page on either side, so that no edge of it shows. */
const FADE_REACH = 4000;

/** The most laps drawn after the one that is played. */
const MOST_LAPS = 4;

export type { LoopBars };

/** What the pointer is doing: pressed on the tab (a tap seeks), or holding one end of the loop; and the loop so far. */
interface Drag {
  pointer: number;
  downX: number;
  end?: LoopEnd;
  /** From the pointer to the line of the end it holds, in pixels of the ribbon's own. */
  grab?: number;
  draft?: LoopBars;
}

export function TabRibbon({ ribbon, span, width, title = "Tab", form = "full", scale = 1, ticksInView, playheadAt, trimmed = false, piece = "", again = false, onTrim, reducedMotion, loop, barCount, onSeekBar, onSeek, onLoop }: TabRibbonProps): ReactNode {
  const paged = useReducedMotion(reducedMotion);
  const { bars, glyphs, lines, playheadX } = ribbon;
  const wide = pageWidth(span, width, form, ticksInView);
  const place = pagePlace(ribbon, width, wide, form, paged, playheadAt);
  // What the bars in sight hold; once something needed room, it keeps it (nothing moves back while a piece plays).
  const needed = useRef<{ piece: string; needs: RibbonNeeds }>({ piece, needs: NO_NEEDS });
  if (needed.current.piece !== piece) needed.current = { piece, needs: NO_NEEDS };
  const read = trimmed ? ribbonNeeds(ribbon, wide, { page: place.page, width }) : NO_NEEDS;
  if (!sameNeeds(both(needed.current.needs, read), needed.current.needs)) needed.current = { piece, needs: both(needed.current.needs, read) };
  const trim = trimmed ? ribbonTrim(needed.current.needs) : NO_TRIM;
  const height = trimmedHeight(lines, trim);
  // Where the trimmed tab has no room for a point of the playhead, that end is flat: a point would print over the number.
  const flat = [trim.lift > 0 ? "top" : "", ribbonHeight(lines) - lineY(lines) - trim.bottom < POINT_ROOM ? "foot" : ""].join(" ").trim() || undefined;
  const told = useRef<RibbonTrim | null>(null);
  useLayoutEffect(() => {
    if (told.current !== null && told.current.lift === trim.lift && told.current.top === trim.top && told.current.bottom === trim.bottom) return;
    told.current = trim;
    onTrim?.(trim);
  });
  const seen = form === "still" ? null : barsInSight(bars, place.page, wide, width);
  const { startTick, endTick } = span;
  const stops = useMemo(() => stopsOf(bars, { startTick, endTick }), [bars, startTick, endTick]);

  const host = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** The loop being drawn or changed, until the pointer is let go. */
  const [draft, setDraft] = useState<LoopBars | null>(null);
  const still = form === "still";
  const loops = form === "full" && onLoop !== undefined;
  const live = !still && (loops || onSeek !== undefined);
  const ends = draft ?? loop ?? null;
  // As on the song map: Escape lets go without moving the end, and a held end goes with its loop.
  const drawing = draft !== null;
  useEffect(() => {
    if (!drawing) return undefined;
    const key = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      drag.current = null;
      setDraft(null);
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [drawing]);
  const cleared = (loop ?? null) === null;
  useEffect(() => {
    if (!cleared || drag.current?.end === undefined) return;
    drag.current = null;
    setDraft(null);
  }, [cleared]);

  /** Pixels of the ribbon's own from its left edge to a place in the window: the ribbon may be drawn at a scale. */
  const local = (clientX: number): number => {
    const box = host.current?.getBoundingClientRect();
    if (box === undefined) return clientX;
    return (clientX - box.left) * (box.width > 0 ? width / box.width : 1);
  };
  /** The place on the page (0 to 1) under a point of the ribbon's own, as the page is now. */
  const under = (x: number): number => (x - place.page) / wide;

  const down = (e: PointerEvent, what: { end: LoopEnd; grab: number } | null): void => {
    if (e.button !== 0 || drag.current !== null || stops.length < 2) return;
    host.current?.setPointerCapture(e.pointerId);
    drag.current = { pointer: e.pointerId, downX: e.clientX, ...what };
  };
  const move = (e: PointerEvent): void => {
    const d = drag.current;
    // Only an end that is held moves anything: a press that drags on the tab is the page's own, and scrolls it.
    if (d === null || d.pointer !== e.pointerId || !loops || d.end === undefined || (d.draft === undefined && Math.abs(e.clientX - d.downX) < TAP_PX)) return;
    const from = d.draft ?? loop;
    if (from === null || from === undefined) return;
    // At the side it is heading for, it goes on past what is in sight.
    const box = host.current?.getBoundingClientRect();
    const side = box === undefined ? undefined : e.clientX > d.downX && box.right - e.clientX <= DRAG_EDGE ? 1 : e.clientX < d.downX && e.clientX - box.left <= DRAG_EDGE ? -1 : undefined;
    const edge = side === undefined ? undefined : ({ side, page: place.page, wide, width, at: endBar(d.end, loop ?? from) } as const);
    const bar = draggedBarLine(bars, under(local(e.clientX) + (d.grab ?? 0) + LEAD), d.end, edge);
    if (bar === undefined) return;
    const next = movedEnd(d.end, from, bar, pieceEnd + 1);
    d.draft = next;
    setDraft(next);
  };
  const up = (e: PointerEvent): void => {
    const d = drag.current;
    if (d === null || d.pointer !== e.pointerId) return;
    drag.current = null;
    setDraft(null);
    if (e.type === "pointercancel") return;
    if (d.draft !== undefined) {
      if (d.draft.fromBar !== loop?.fromBar || d.draft.toBar !== loop.toBar) onLoop?.(d.draft.fromBar, d.draft.toBar);
    } else if (d.end === undefined && Math.abs(e.clientX - d.downX) < TAP_PX) {
      // Half a touch target either side of the playhead counts as on it.
      const stop = tapStop(stops, under(local(e.clientX)), playheadX, target / 2 / wide);
      if (stop !== undefined) onSeek?.(stop.tick);
    }
  };

  const now = barAt(bars, playheadX);
  const [firstBar, lastBar] = [bars[0]?.index ?? 0, bars[bars.length - 1]?.index ?? 0];
  /** Bars the Position slider goes through, the last one's `index`. Only those of the page when the length of the piece is not known. */
  const pieceEnd = barCount === undefined ? lastBar : Math.max(barCount - 1, lastBar);

  /** Keys on a loop end (`keyedEnd`). */
  const nudge = (end: LoopEnd, e: KeyboardEvent): void => {
    if (loop === null || loop === undefined || held(e)) return;
    const next = keyedEnd(end, loop, e.key, pieceEnd + 1);
    if (next === undefined) return;
    // The ribbon's own keys: they must not also change the tempo or step through the piece.
    e.preventDefault();
    e.stopPropagation();
    if (next.fromBar !== loop.fromBar || next.toBar !== loop.toBar) onLoop?.(next.fromBar, next.toBar);
  };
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

  /** Where a loop end stands on the page (0 to 1): on the line of its bar, or at the edge it is past when that bar is not on the page. */
  const lineOf = (end: LoopEnd, bar: number): number => {
    const on = bars.find((b) => b.index === bar - 1);
    if (on !== undefined) return end === "start" ? on.x0 : on.x1;
    return bar - 1 < firstBar ? 0 : 1;
  };
  /** The part of the loop that is on the page. */
  const drawn = draft === null ? ribbon.loop : { x1: lineOf("start", draft.fromBar), x2: lineOf("end", draft.toBar) };
  const onPage = drawn !== null && drawn.x2 > drawn.x1;
  const starts = ends === null || ends.fromBar - 1 >= firstBar;
  const stopsHere = ends === null || ends.toBar - 1 <= lastBar;

  // The ribbon may be drawn smaller as a whole: what is held or touched is as many pixels of the window as it should be, whatever the scale.
  const [side, target] = [round(HANDLE / scale), round(TARGET / scale)];
  /** Where an end stands, by the line of its bar: an end that has run off the ribbon waits at the edge, so that it can always be reached. */
  const lineLeft = (end: LoopEnd, loopBars: LoopBars): number => {
    const line = place.page + lineOf(end, end === "start" ? loopBars.fromBar : loopBars.toBar) * wide - LEAD;
    const room: [number, number] = end === "start" ? [0, width - 2 * side] : [side, width - side];
    return Math.min(room[1], Math.max(room[0], line - side));
  };
  const handle = (end: LoopEnd, loopBars: LoopBars): ReactNode => {
    const own = lineLeft(end, loopBars);
    // On a loop narrower than an end the two would cover each other: the end of the loop is put beside the start, never over it.
    const left = end === "end" ? Math.max(own, lineLeft("start", loopBars) + side) : own;
    const { min, max } = endRange(end, loopBars, pieceEnd + 1);
    return (
      <div
        className="op-ribbon-handle"
        role="slider"
        tabIndex={0}
        aria-label={end === "start" ? "Loop start" : "Loop end"}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={endBar(end, loopBars)}
        aria-valuetext={endValue(end, loopBars)}
        style={{ transform: `translateX(${round(left)}px)`, width: side, height: side }}
        onKeyDown={(e) => nudge(end, e)}
        onPointerDown={(e) => {
          e.stopPropagation();
          down(e, { end, grab: own + side - local(e.clientX) });
        }}
      >
        <span aria-hidden="true">{end === "start" ? "A" : "B"}</span>
      </div>
    );
  };

  /** The laps after this one that begin in sight; a short drill has several. */
  const laps = again && !still && wide > 0 ? Array.from({ length: Math.min(MOST_LAPS, Math.max(0, Math.ceil((width - place.page) / wide) - 1)) }, (_, i) => i + 1) : [];

  /** The tab outside the loop, faded: a veil of paper before it and after it, that is not there for the pointer or a screen reader. */
  const fade = (side: string, left: number, w: number): ReactNode => <div key={side} className="op-ribbon-fade" data-part="loop-fade" data-side={side} aria-hidden="true" style={{ left: round(left), width: round(w) }} />;
  const fades: ReactNode[] = [];
  if (ends !== null && form !== "still") {
    if (!onPage) fades.push(fade("outside", -FADE_REACH, wide + 2 * FADE_REACH));
    else {
      const [a, b] = [drawn.x1 * wide - LEAD, drawn.x2 * wide - LEAD];
      if (starts) fades.push(fade("before", -FADE_REACH, a + FADE_REACH));
      if (stopsHere) fades.push(fade("after", b, wide + FADE_REACH - b));
    }
  }

  return (
    <div
      ref={host}
      className={`op-ribbon${live ? " op-ribbon-live" : ""}`}
      data-form={form}
      style={scale === 1 ? { width, height } : { width, height, zoom: scale }}
      {...(live ? { onPointerDown: (e: PointerEvent) => down(e, null), onPointerMove: move, onPointerUp: up, onPointerCancel: up } : {})}
    >
      <div className="op-ribbon-sheet" style={{ top: -trim.top, height: ribbonHeight(lines) }}>
        <div className="op-ribbon-page" data-part="page" style={{ transform: `translate3d(${round(place.page)}px, 0, 0)` }}>
          {onPage ? <LoopRegion x1={drawn.x1} x2={drawn.x2} starts={starts} stops={stopsHere} wide={wide} lines={lines} /> : null}
          <RibbonPage lines={lines} bars={bars} glyphs={glyphs} wide={wide} title={title} firstSeen={seen?.first} lastSeen={seen?.last} barLift={trim.lift} />
          {fades}
          {laps.map((lap) => (
            <div key={lap} className="op-ribbon-again" data-part="next-lap" aria-hidden="true" style={{ left: round(lap * wide) }}>
              <RibbonPage lines={lines} bars={bars} glyphs={glyphs} wide={wide} title="" barLift={trim.lift} />
            </div>
          ))}
        </div>
      </div>
      {still ? null : <div className="op-ribbon-playhead" data-part="playhead" data-flat={flat} aria-hidden="true" style={{ transform: `translateX(${round(place.playhead)}px)`, top: Math.max(0, PLAYHEAD_TOP - trim.top + trim.lift), bottom: Math.max(0, PLAYHEAD_FOOT - trim.bottom) }} />}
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
          style={{ transform: `translateX(${round(place.playhead - target / 2)}px)`, width: target }}
          onKeyDown={seekBar}
        />
      )}
      {loops && ends !== null ? (
        <>
          {handle("start", ends)}
          {handle("end", ends)}
        </>
      ) : null}
    </div>
  );
}

/** A key pressed with a modifier belongs to the browser or to a screen reader. */
const held = (e: KeyboardEvent): boolean => e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;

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
