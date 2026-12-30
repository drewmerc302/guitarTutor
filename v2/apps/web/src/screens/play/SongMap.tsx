import { memo, useEffect, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { DENSITY, Glyph, useDensity, type Density } from "../../design";
import { endBar, endRange, endValue, keyedEnd, movedEnd, type LoopBars, type LoopEnd } from "../../parts/ribbonLayout";
import { safeText } from "../../design/text";
import { useCommands, usePlay, type Bookmark, type SongSection } from "../../session";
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

/**
 * The room kept over the strip for the ends of a loop and the label beside a held one: 24 px with a mouse, and no less than
 * the label is tall. On touch 38 px: an end is 44 to press and reaches 6 px up into the blank under the neck, since with
 * 44 kept the map would not fit a window 1024 by 768.
 */
export function mapRoom(density: Density, rootFont: number): number {
  const { text } = DENSITY[density];
  return Math.ceil(Math.max(density === "touch" ? 38 : 24, (1.4 * text * rootFont) / 16 + 4));
}

/** How tall the map is: that room, and the strip with its numbers, which is more than a control of the density, so that it is as easy to hit. */
export function mapHeight(density: Density, rootFont: number): number {
  const { control, text } = DENSITY[density];
  const k = rootFont / 16;
  return mapRoom(density, rootFont) + Math.ceil(Math.max(control * k, BLOCK + 1.2 * text * k + FOOT));
}

/** The row under that room for the bookmarks, right over the names of the sections, kept only while the song has some. */
export const flagRoom = (density: Density): number => (density === "touch" ? 38 : 24);

/** The slim row for the names of the sections, right over the strip, kept only for a song that has some. */
export function namesRoom(density: Density, rootFont: number): number {
  const { text } = DENSITY[density];
  return Math.ceil(Math.max(density === "touch" ? 28 : 22, (1.4 * text * rootFont) / 16));
}

/** The tick of a name and the paper beside it, in pixels. */
const NAME_PAD = 8;

/**
 * Where each section's name stands: from its first bar to the next one's. `text`: there is room for three letters and the
 * dots that cut it (or for all of a shorter name); without, only its tick is drawn.
 */
export function sectionBoxes(sections: readonly SongSection[], wide: number, width: number, figure: number): { left: number; width: number; text: boolean }[] {
  return sections.map((s, i) => {
    const left = (s.bar - 1) * wide;
    const next = sections[i + 1];
    const room = (next === undefined ? width : (next.bar - 1) * wide) - left;
    return { left, width: room, text: room >= Math.min(4, s.name.length) * figure + NAME_PAD };
  });
}

/** The keys of a row with one tab stop: the arrows, Home and End move among its `count` buttons. */
function rowKeys(e: KeyboardEvent<HTMLButtonElement>, i: number, count: number): void {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const next = { ArrowLeft: i - 1, ArrowDown: i - 1, ArrowRight: i + 1, ArrowUp: i + 1, Home: 0, End: count - 1 }[e.key];
  if (next === undefined) return;
  // Its own keys: they must not also change the speed.
  e.preventDefault();
  e.stopPropagation();
  (e.currentTarget.parentElement?.children[Math.min(count - 1, Math.max(0, next))] as HTMLElement | undefined)?.focus();
}

/** The names of the sections over their bars: one tab stop, the arrows among them, a press or Enter to go to the first bar. */
function Names({ sections, onGo, wide, width, figure, top, height }: { sections: readonly SongSection[]; onGo: (bar: number) => void; wide: number; width: number; figure: number; top: number; height: number }): ReactNode {
  const [held, setHeld] = useState(0);
  if (sections.length === 0) return null;
  const boxes = sectionBoxes(sections, wide, width, figure);
  const stop = sections.some((s) => s.bar === held) ? held : sections[0]?.bar;
  return (
    <div className="play-map-names" role="group" aria-label="Sections on the map" data-free={top === 0 ? "" : undefined} style={{ top, height }}>
      {sections.map((s, i) => {
        const box = boxes[i] ?? { left: 0, width: 0, text: false };
        const name = safeText(s.name, 60);
        return (
          <button
            key={s.bar}
            type="button"
            className="play-map-name"
            data-near={box.left < NEAR ? "start" : box.left > width - NEAR ? "end" : undefined}
            tabIndex={s.bar === stop ? 0 : -1}
            aria-label={`Section ${name}, bar ${String(s.bar)}`}
            style={{ left: box.left, width: box.width, lineHeight: `${String(height)}px` }}
            onFocus={() => setHeld(s.bar)}
            onClick={() => onGo(s.bar)}
            onKeyDown={(e) => rowKeys(e, i, sections.length)}
          >
            {box.text ? (
              <span className="play-map-name-text" aria-hidden="true">
                {name}
              </span>
            ) : null}
            <span className="play-map-name-full" aria-hidden="true">
              {name}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Where the flags stand (the left of each, `side` across at the least), for bars in order over a strip `width` wide with bars `wide`:
 * at the start of its bar, and pushed off its neighbors so that each can be pressed. Where there is not room for all side
 * by side, they overlap evenly.
 */
export function flagPlaces(bars: readonly number[], wide: number, width: number, side: number): number[] {
  const apart = Math.min(side, (width - side) / Math.max(1, bars.length - 1));
  const out: number[] = [];
  for (const bar of bars) out.push(Math.max((bar - 1) * wide, out.length === 0 ? 0 : (out[out.length - 1] ?? 0) + apart));
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i] ?? 0, width - side - (out.length - 1 - i) * apart);
  return out;
}

/** The flag and the paper round it and its name, in pixels. */
const FLAG_PAD = 24;

/** The room of each flag, to the next one or the end of the strip, and whether its name stands beside it (three letters and the dots at the least) and all of it. */
export function flagRooms(names: readonly string[], places: readonly number[], width: number, figure: number): { width: number; text: boolean; whole: boolean }[] {
  return names.map((name, i) => {
    const room = (places[i + 1] ?? width) - (places[i] ?? 0);
    return { width: room, text: room >= Math.min(4, name.length) * figure + FLAG_PAD, whole: room >= name.length * figure + FLAG_PAD };
  });
}

/** Near an end of the strip the name of a flag does not reach past it. */
const NEAR = 120;

/** The bookmarks over their bars, a flag and the name each: one tab stop, the arrows among them, a press or Enter to go. */
function Flags({ wide, width, side, top, figure }: { wide: number; width: number; side: number; top: number; figure: number }): ReactNode {
  const marks = usePlay((s) => s.bookmarks);
  const { play } = useCommands();
  const [held, setHeld] = useState<string | null>(null);
  if (marks === null || marks.length === 0) return null;
  const sorted: readonly Bookmark[] = [...marks].sort((a, b) => a.bar - b.bar);
  const names = sorted.map((m) => safeText(m.name, 60));
  const places = flagPlaces(
    sorted.map((m) => m.bar),
    wide,
    width,
    side,
  );
  const rooms = flagRooms(names, places, width, figure);
  const stop = sorted.some((m) => m.id === held) ? held : sorted[0]?.id;
  return (
    <div className="play-map-flags" role="group" aria-label="Bookmarks on the map">
      {sorted.map((m, i) => {
        const left = places[i] ?? 0;
        const room = rooms[i] ?? { width: side, text: false, whole: false };
        const name = names[i] ?? "";
        return (
          <button
            key={m.id}
            type="button"
            className="play-map-flag"
            data-near={left < NEAR ? "start" : left > width - NEAR ? "end" : undefined}
            tabIndex={m.id === stop ? 0 : -1}
            aria-label={`Bookmark ${name}, bar ${String(m.bar)}`}
            style={{ left, top, height: side, minWidth: side, maxWidth: Math.max(side, room.width) }}
            onFocus={() => setHeld(m.id)}
            onClick={() => play.goToBookmark(m.id)}
            onKeyDown={(e) => rowKeys(e, i, sorted.length)}
          >
            <Glyph name="bookmark" />
            {room.text ? (
              <span className="play-map-flag-text" aria-hidden="true">
                {name}
              </span>
            ) : null}
            {room.whole ? null : (
              <span className="play-map-flag-full" aria-hidden="true">
                {name}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Where an end of the loop is pressed (from the left of the strip), and where its letter stands in that square. */
export interface MapEnd {
  left: number;
  badge: number;
}

/**
 * The squares of A and B, `side` across, over a strip `width` wide with bars `wide`: A on the left edge of the loop and B
 * on the right one, their letters (`badge` across) on those edges. On a short loop B stands beside A, never over it.
 */
export function mapEnds(loop: LoopBars, wide: number, width: number, side: number, badge: number): Record<LoopEnd, MapEnd> {
  const [x1, x2] = [(loop.fromBar - 1) * wide, loop.toBar * wide];
  const within = (x: number, most: number): number => Math.min(most, Math.max(0, x));
  const a = within(x1, width - 2 * side);
  const b = within(Math.max(x2 - side, a + side), width - side);
  return { start: { left: a, badge: within(x1 - a, side - badge) }, end: { left: b, badge: within(x2 - badge - b, side - badge) } };
}

/**
 * The bar an end is dragged to, with the pointer `x` along the strip and `grab` from there to the edge of the loop that
 * the end holds: the bar line nearest to that edge. Off either side of the strip it is the song's end.
 */
export function barOfEnd(end: LoopEnd, x: number, grab: number, width: number, count: number): number {
  if (width <= 0) return 1;
  const edge = x <= 0 ? 0 : x >= width ? width : x + grab;
  const line = Math.round((edge / width) * count);
  return end === "start" ? line + 1 : line;
}

/**
 * Where the label of a held end stands, `wide` across: outside the two ends on its own side, or else on the other side of
 * both, or between them; never over one. `before`: it ends at `left` instead of starting there.
 */
export function endLabelPlace(end: LoopEnd, ends: Record<LoopEnd, MapEnd>, side: number, wide: number, width: number): { left: number; before: boolean } {
  const before = { left: ends.start.left, before: true };
  const after = { left: ends.end.left + side, before: false };
  const fits = (p: { before: boolean }): boolean => (p.before ? ends.start.left >= wide : ends.end.left + side + wide <= width);
  return (end === "start" ? [before, after] : [after, before]).find(fits) ?? { left: ends.start.left + side, before: false };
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

/** A held end of the loop: which, by what pointer, how far its edge is from the pointer, and the loop as it will be. */
interface HeldEnd {
  end: LoopEnd;
  pointer: number;
  grab: number;
  draft: LoopBars;
}

export interface MapProps {
  /** One per bar: whether something is played in it. */
  notes: readonly boolean[];
  /** The parts of the song, each at its first bar, and the part each bar is in. */
  sections: readonly SongSection[];
  inSection: readonly (string | null)[];
  /** The present bar, from 1. */
  bar: number;
  onBar: (bar: number) => void;
  /** A name was pressed: the first bar of its part. */
  onSection: (bar: number) => void;
  loop?: LoopBars | null;
  onLoop?: (loop: LoopBars) => void;
  height: number;
  room: number;
  names: number;
  /** The height of the row for the flags of the bookmarks; 0 without. */
  flags?: number;
}

/** The map of the piece in the player, with its loop and its bookmarks. */
export function SongMap(sizes: { height: number; room: number; flags: number; names: number }): ReactNode {
  const map = usePlay((s) => s.songMap);
  const bar = usePlay((s) => s.transport?.bar ?? 1);
  const from = usePlay((s) => s.transport?.loop?.fromBar);
  const to = usePlay((s) => s.transport?.loop?.toBar);
  const itemId = usePlay((s) => s.itemId);
  const { play } = useCommands();
  if (map === null || map.notes.length === 0) return null;
  return (
    <MapView
      {...sizes}
      notes={map.notes}
      sections={map.sections}
      inSection={map.inSection}
      bar={bar}
      onBar={play.seekBar}
      // A part of a song of the Library is opened as a place, without the loop.
      onSection={(first) => (itemId === null ? play.seekBar(first) : void play.openAt(itemId, { bar: first }))}
      loop={from === undefined || to === undefined ? null : { fromBar: from, toBar: to }}
      onLoop={(loop) => play.setLoopBars(loop.fromBar, loop.toBar)}
    />
  );
}

/**
 * The whole song, a block a bar (dark where the track has notes), over the row of controls. A press or a drag goes to a
 * bar, once, when it is let go; for a keyboard it is a slider with the keys of the tab's Position. While a loop is set
 * its ends, A and B, stand over the strip and are dragged to any bar; the loop is set once, when one is let go. It
 * reads only the slow state: while the piece plays nothing but the present bar's block moves.
 */
export function MapView({ notes, sections, inSection, bar, onBar, onSection, loop = null, onLoop, height, room, names, flags = 0 }: MapProps): ReactNode {
  const from = loop?.fromBar;
  const to = loop?.toBar;
  const density = useDensity();
  const [ref, size] = useMeasure<HTMLDivElement>({ width: 1180, height: 0 });
  /** Where the pointer is along the map, over it or holding it. */
  const [at, setAt] = useState<number | null>(null);
  const [held, setHeld] = useState<number | null>(null);
  const [taken, setTaken] = useState<HeldEnd | null>(null);
  const holds = held !== null || taken !== null;
  // Escape lets go without going, or without moving the end.
  useEffect(() => {
    if (!holds) return undefined;
    const key = (e: globalThis.KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setHeld(null);
      setAt(null);
      setTaken(null);
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [holds]);
  // A held end goes with its loop.
  useEffect(() => {
    if (from === undefined) setTaken(null);
  }, [from]);
  const count = notes.length;
  const width = size.width;
  const wide = width / count;
  const figure = FIGURE * ((ref.current === null ? 0 : parseFloat(getComputedStyle(ref.current).fontSize)) || 14);
  const place = (e: PointerEvent<HTMLDivElement>): number => e.clientX - e.currentTarget.getBoundingClientRect().left;
  /** The same along the strip, for a pointer that an end has. */
  const along = (e: PointerEvent): number => e.clientX - (ref.current?.getBoundingClientRect().left ?? 0);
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
    if (target !== bar) onBar(target);
  };
  const shown = held ?? at;
  const section = shown === null ? "" : safeText((sections.length > 0 ? inSection[barAtPlace(shown, width, count) - 1] : null) ?? "", 60);
  const drawn = loop === null ? null : (taken?.draft ?? loop);
  /** The square of an end that is pressed: its foot is on the strip, also where it is taller than the room. */
  const side = Math.max(density === "touch" ? 44 : 24, room);
  const [badge, tall] = side >= 44 ? [28, 26] : [20, 20];
  const ends = drawn === null ? null : mapEnds(drawn, wide, width, side, badge);
  const set = (next: LoopBars): void => {
    if (next.fromBar !== from || next.toBar !== to) onLoop?.(next);
  };
  const dragged = (h: HeldEnd, now: LoopBars, e: PointerEvent): LoopBars => movedEnd(h.end, now, barOfEnd(h.end, along(e), h.grab, width, count), count);
  const handle = (end: LoopEnd, now: LoopBars, where: MapEnd): ReactNode => {
    const { min, max } = endRange(end, now, count);
    return (
      <div
        className="play-map-end"
        role="slider"
        tabIndex={0}
        aria-label={end === "start" ? "Loop start on the map" : "Loop end on the map"}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={endBar(end, now)}
        aria-valuetext={endValue(end, now)}
        style={{ left: where.left, top: room - side, width: side, height: side }}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || loop === null) return;
          const next = keyedEnd(end, loop, e.key, count);
          if (next === undefined) return;
          // Its own keys: they must not also change the speed.
          e.preventDefault();
          e.stopPropagation();
          set(next);
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 || taken !== null || loop === null) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const edge = end === "start" ? (loop.fromBar - 1) * wide : loop.toBar * wide;
          setTaken({ end, pointer: e.pointerId, grab: edge - along(e), draft: loop });
        }}
        onPointerMove={(e) => {
          if (taken === null || taken.pointer !== e.pointerId || loop === null) return;
          setTaken({ ...taken, draft: dragged(taken, loop, e) });
        }}
        onPointerUp={(e) => {
          if (taken === null || taken.pointer !== e.pointerId || loop === null) return;
          set(dragged(taken, loop, e));
          setTaken(null);
        }}
        onPointerCancel={() => setTaken(null)}
      >
        <span aria-hidden="true" style={{ left: where.badge, width: badge, height: tall }}>
          {end === "start" ? "A" : "B"}
        </span>
      </div>
    );
  };
  const says = taken === null ? "" : `Bar ${String(endBar(taken.end, taken.draft))}`;
  const label = taken === null || ends === null ? null : endLabelPlace(taken.end, ends, side, says.length * figure + 14, width);
  return (
    <div className="play-map-wrap" style={{ height: height + flags + names, paddingTop: flags + room + names }}>
      {flags > 0 ? <Flags wide={wide} width={width} side={density === "touch" ? 44 : 24} top={room + flags - (density === "touch" ? 44 : 24)} figure={figure} /> : null}
      {/* Between the room and the strip, under the bookmarks: the ends of a loop stand over both, never on them. */}
      {names > 0 ? <Names sections={sections} onGo={onSection} wide={wide} width={width} figure={figure} top={flags + room} height={names} /> : null}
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
        style={{ height: height - room }}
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
          onBar(barAtPlace(place(e), width, count));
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
        {drawn === null ? null : <div className="play-map-loop" data-part="map-loop" style={{ left: (drawn.fromBar - 1) * wide, width: (drawn.toBar - drawn.fromBar + 1) * wide }} />}
        {mapNumbers(count, width, figure).map((n) => (
          <span key={n} className="play-map-number" aria-hidden="true" style={n === 1 ? { left: 0 } : { left: (n - 0.5) * wide, transform: "translateX(-50%)" }}>
            {n}
          </span>
        ))}
        {shown === null ? null : (
          <span
            className="play-map-label"
            aria-hidden="true"
            // With a name it is long: it leans in from the ends, as far as the pointer is along the map.
            style={section === "" ? { left: `clamp(2.5rem, ${String(shown)}px, calc(100% - 2.5rem))` } : { left: shown, transform: `translateX(-${String(Math.min(100, Math.max(0, (100 * shown) / width)))}%)` }}
          >
            {`Bar ${String(barAtPlace(shown, width, count))}${section === "" ? "" : `, ${section}`}`}
          </span>
        )}
      </div>
      {drawn === null || ends === null ? null : (
        <>
          {handle("start", drawn, ends.start)}
          {handle("end", drawn, ends.end)}
        </>
      )}
      {label === null ? null : (
        <span className="play-map-end-label" aria-hidden="true" style={{ top: 0, left: label.left, transform: label.before ? "translateX(-100%)" : undefined }}>
          {says}
        </span>
      )}
    </div>
  );
}
