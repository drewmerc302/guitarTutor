/**
 * Chords dragged on the page of the progressions: a box to another place, or a chord of the key in among the boxes. A
 * mouse drags at once; a finger holds still for a moment first, for a finger that moves is scrolling. Nothing moves
 * until the chord is let go: a bar shows where it will be, or, beside the same chord, the box that grows.
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";

/** The chord that is dragged: a box of the progression by its place, or (`null`) one that is not in it yet. */
export interface DraggedChord {
  box: number | null;
  name: string;
  numeral: string;
}

export interface ChordDrag {
  /** What is dragged, and the place it is over: before the box of this number, after the last for their count, `null` for none. */
  now: { chord: DraggedChord; gap: number | null } | null;
  /** The list of the boxes. */
  lane: RefObject<HTMLOListElement | null>;
  /** The mark that goes along with the pointer. */
  mark: RefObject<HTMLDivElement | null>;
  /** For `onPointerDown` of what can be dragged. */
  grab(e: ReactPointerEvent<HTMLElement>, chord: DraggedChord): void;
}

/** A mouse that moves this far, in pixels, drags; a finger that does so before its time is up scrolls. */
const SLACK = 6;
const HOLD_MS = 280;
/** Farther than this from the boxes, in pixels, the chord is not put anywhere. */
const REACH = 48;

/** The place among the boxes that a point is over. What follows the boxes in the list counts as the place after the last. */
function gapAt(lane: HTMLElement, x: number, y: number): number | null {
  const all = lane.getBoundingClientRect();
  if (x < all.left - REACH || x > all.right + REACH || y < all.top - REACH || y > all.bottom + REACH) return null;
  const count = lane.querySelectorAll(":scope > .practice-box").length;
  const places = [...lane.children].map((li, i) => ({ at: Math.min(i, count), box: li.getBoundingClientRect() }));
  const away = (r: DOMRect): number => Math.max(r.top - y, y - r.bottom, 0);
  const nearest = Math.min(...places.map((p) => away(p.box)));
  const row = places.filter((p) => away(p.box) === nearest);
  const before = row.find((p) => x < (p.box.left + p.box.right) / 2);
  return before?.at ?? Math.min((row.at(-1)?.at ?? 0) + 1, count);
}

export function useChordDrag(onDrop: (chord: DraggedChord, gap: number) => void): ChordDrag {
  const [now, setNow] = useState<ChordDrag["now"]>(null);
  const lane = useRef<HTMLOListElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const point = useRef({ x: 0, y: 0 });
  /** Ends what goes on without putting the chord anywhere. */
  const stop = useRef<(() => void) | null>(null);
  const drop = useRef(onDrop);
  useEffect(() => {
    drop.current = onDrop;
  });
  useEffect(() => () => stop.current?.(), []);

  const place = useCallback((): void => {
    const el = mark.current;
    if (el === null) return;
    // Measured from where it is at rest: what it is fixed to need not be the window.
    el.style.transform = "none";
    const rest = el.getBoundingClientRect();
    el.style.transform = `translate(${String(point.current.x - rest.left + 12)}px, ${String(point.current.y - rest.top + 12)}px)`;
  }, []);
  useLayoutEffect(place, [now, place]);

  const grab = useCallback(
    (down: ReactPointerEvent<HTMLElement>, chord: DraggedChord): void => {
      if (down.button !== 0 || !down.isPrimary) return;
      stop.current?.();
      const { pointerId, clientX, clientY } = down;
      const finger = down.pointerType === "touch";
      const listening = new AbortController();
      const { signal } = listening;
      let dragging = false;
      let gap: number | null = null;
      let timer = 0;

      const over = (): void => {
        const next = lane.current === null ? null : gapAt(lane.current, point.current.x, point.current.y);
        if (next !== gap) setNow({ chord, gap: next });
        gap = next;
      };
      const begin = (): void => {
        dragging = true;
        setNow({ chord, gap: null });
        over();
      };
      const end = (): void => {
        window.clearTimeout(timer);
        listening.abort();
        stop.current = null;
        if (!dragging) return;
        setNow(null);
        // The press that began it is not also a press on the button under it.
        const swallow = (e: Event): void => {
          e.preventDefault();
          e.stopPropagation();
        };
        window.addEventListener("click", swallow, { capture: true });
        window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      };
      stop.current = end;
      point.current = { x: clientX, y: clientY };
      if (finger) timer = window.setTimeout(begin, HOLD_MS);

      window.addEventListener(
        "pointermove",
        (e) => {
          if (e.pointerId !== pointerId) return;
          const far = Math.hypot(e.clientX - clientX, e.clientY - clientY) > SLACK;
          if (!dragging && !far) return;
          if (!dragging && finger) {
            end();
            return;
          }
          point.current = { x: e.clientX, y: e.clientY };
          if (!dragging) begin();
          else over();
          place();
        },
        { signal },
      );
      window.addEventListener(
        "pointerup",
        (e) => {
          if (e.pointerId !== pointerId) return;
          const to = dragging ? gap : null;
          end();
          if (to !== null) drop.current(chord, to);
        },
        { signal },
      );
      window.addEventListener("pointercancel", end, { signal });
      window.addEventListener("blur", end, { signal });
      window.addEventListener(
        "keydown",
        (e) => {
          if (!dragging || e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          end();
        },
        { signal, capture: true },
      );
      // While a finger drags, the page stays where it is, and the menu of a long press stays away.
      const still = (e: Event): void => {
        if (dragging && e.cancelable) e.preventDefault();
      };
      window.addEventListener("touchmove", still, { signal, passive: false });
      window.addEventListener("contextmenu", still, { signal });
    },
    [place],
  );
  return { now, lane, mark, grab };
}

/** The dragged chord beside the pointer. */
export function DragMark({ drag }: { readonly drag: ChordDrag }): ReactNode {
  if (drag.now === null) return null;
  const { numeral, name } = drag.now.chord;
  return (
    <div ref={drag.mark} className="practice-drag" data-part="drag" aria-hidden="true">
      <span className="practice-prog-numeral">{numeral}</span>
      <span className="practice-prog-name">{name}</span>
    </div>
  );
}

/** How a box shows that the dragged chord goes before or after it, or that it becomes one with it and lasts so many bars. */
export type DropMark = { side: "before" | "after" } | { side: "join"; bars: number };

/** Where the mark of the drop is, for the boxes as they are; none where letting go changes nothing. */
export function dropMark(boxes: readonly { name: string; bars: number }[], now: ChordDrag["now"]): { at: number; mark: DropMark } | null {
  if (now === null || now.gap === null || boxes.length === 0) return null;
  const { chord, gap } = now;
  if (chord.box !== null && (gap === chord.box || gap === chord.box + 1)) return null;
  const bars = chord.box === null ? 1 : (boxes[chord.box]?.bars ?? 1);
  for (const at of [gap - 1, gap]) {
    const beside = boxes[at];
    if (beside !== undefined && beside.name === chord.name) return { at, mark: { side: "join", bars: beside.bars + bars } };
  }
  return gap < boxes.length ? { at: gap, mark: { side: "before" } } : { at: gap - 1, mark: { side: "after" } };
}
