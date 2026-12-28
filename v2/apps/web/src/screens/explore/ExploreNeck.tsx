import { useCallback, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { color, palette, rule, useScale } from "../../design";
import { NeckView, Swatch, type NeckGridOptions } from "../../neck";
import type { ExploreCommands, ExploreState } from "../../session";
import { endWords, heard, placeWords } from "./say";
import { PAGE_FRETS, type DrawingSize } from "./size";
import { useSay } from "./Status";
import { keyItems, type KeyItem } from "./words";

/** The last fret the neck is drawn to; the session keeps the window inside it. */
const LAST_FRET = 24;

/** A faint note as the key shows it: small, a dotted ring in the faded ink, no ground, as on the neck. */
function FaintSwatch(): ReactNode {
  return (
    <svg data-part="swatch" width={24} height={24} viewBox="-16 -16 32 32" aria-hidden="true" focusable="false">
      <circle r={9} fill="none" stroke={color.faded} strokeWidth={2} strokeDasharray="0.1 4.2" strokeLinecap="round" />
    </svg>
  );
}

/** A note of the next position as the key shows it: a plain ring. */
function RingSwatch(): ReactNode {
  return (
    <svg data-part="swatch" width={32} height={32} viewBox="-16 -16 32 32" aria-hidden="true" focusable="false">
      <circle r={10.5} fill={color.paper} stroke={color.ink} strokeWidth={rule.plain} />
    </svg>
  );
}

/** The pick order as the key shows it: a short dashed arrow in the red of the line on the neck. */
function ArrowSwatch(): ReactNode {
  return (
    <svg data-part="swatch" width={32} height={24} viewBox="0 0 32 24" aria-hidden="true" focusable="false">
      <path d="M2,12 H21" stroke={palette.go} strokeWidth={3} strokeDasharray="5 3" fill="none" />
      <polygon points="30,12 20,6 20,18" fill={palette.go} />
    </svg>
  );
}

/** The swatch of one item of the key, in the info row and in the help sheet; nothing for an item with no ink of its own. */
export function KeySwatch({ item }: { item: KeyItem }): ReactNode {
  if (item.faint === true) return <FaintSwatch />;
  if (item.ring === true) return <RingSwatch />;
  if (item.arrow === true) return <ArrowSwatch />;
  if (item.colorKey === undefined || item.role === undefined) return null;
  return <Swatch colorKey={item.colorKey} role={item.role} membership={item.membership} />;
}

/** The key to the markers, one line in the info row under the neck. */
export function MarkerKey({ state }: { state: ExploreState }): ReactNode {
  const key = keyItems(state);
  if (key.length === 0) return null;
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
    <ul className="explore-key" role="list" aria-label="What the markers mean">
      {key.map((item) => (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
        <li key={item.id} role="listitem">
          <KeySwatch item={item} />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Where a drag or a key that runs past the end of a page of 12 frets goes: to the other page, once for a whole drag.
 * A drag sends a stream of targets measured from where it started, so it is measured from the page it started on; a key
 * sends one, a fret along from the page in view.
 */
function usePagedPan(loFret: number, onPage: (lo: number) => void): { onPan: (to: number) => void; onPointerDown: () => void } {
  const drag = useRef<number | null>(null);
  const now = useRef({ loFret, onPage });
  useEffect(() => {
    now.current = { loFret, onPage };
  });
  useEffect(() => {
    const end = (): void => {
      drag.current = null;
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  }, []);
  const onPan = useCallback((to: number) => {
    const { loFret: lo, onPage: go } = now.current;
    const from = drag.current ?? lo;
    const page = to > from ? PAGE_FRETS : to < from ? 0 : from;
    if (page !== lo) go(page);
  }, []);
  const onPointerDown = useCallback(() => {
    drag.current = now.current.loFret;
  }, []);
  return { onPan, onPointerDown };
}

/**
 * The neck in the one frame of Explore (DX-06): the same box in every mode, as wide as the main column and as high as the
 * room under the toolbar allows. Where the frame is a page of 12 frets, a drag or a key past its end goes to the other page.
 */
export function ExploreNeck({
  state,
  commands,
  host,
  across,
  size,
  paged,
}: {
  state: ExploreState;
  commands: ExploreCommands;
  /** The box the neck is measured in. */
  host: RefObject<HTMLDivElement | null>;
  /** The width of that box, in the pixels of the UI scale 1. */
  across: number;
  /** The drawing, in the pixels of the UI scale 1. */
  size: DrawingSize;
  /** The frame is a page of 12 frets, not the whole neck. */
  paged: boolean;
}): ReactNode {
  // Worked out in the pixels of a window at the UI scale 1 and shown S times larger (CX-09, DX-01).
  const scale = useScale();
  const { loFret } = state.neck.frets;
  const say = useSay();
  const paging = usePagedPan(loFret, (lo) => commands.dragViewport(lo));
  const grid = useMemo<NeckGridOptions>(
    () => ({
      onPlay: (string, fret) => {
        // A root pressed on a chord may bring another shape up, which is said as the stepper says it.
        if (!commands.auditionNote(string, fret)) return;
        say((s) => {
          const now = s.voicings[s.voicingIndex];
          return heard(now === undefined ? "" : placeWords(now.name, now.index, now.count));
        });
      },
      picked: state.designer.active ? state.designer.notes : undefined,
      pan: { loFret, maxFret: LAST_FRET, onPan: paged ? paging.onPan : commands.dragViewport, onEnd: (end) => say(() => heard(endWords(end))) },
    }),
    [commands, say, state.designer.active, state.designer.notes, loFret, paged, paging.onPan],
  );
  const overlay = useMemo(
    () => (state.overlay === null ? undefined : { membership: state.membership, names: { a: state.detail.title, b: state.overlay.title } }),
    [state.overlay, state.membership, state.detail.title],
  );
  const next = state.nextPosition;
  const plain = useMemo(() => new Set(next?.keys), [next?.keys]);
  const small = useMemo(() => new Set(state.colorNotes), [state.colorNotes]);
  return (
    <div className="explore-neck-area">
      {/* Wider than its room (an upright neck in a narrow window keeps its strings apart): it scrolls across, says so and can be scrolled from the keys. */}
      <div ref={host} className="explore-neck" onPointerDownCapture={paging.onPointerDown} {...(size.width > across + 1 ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}>
        <NeckView neck={state.neck} markers={state.markers} strings={state.strings} size={size} title={state.title} scale={scale} mode="explore" grid={grid} overlay={overlay} outline={state.position.current?.outline} outlineForm={state.type === "arpeggio" ? "band" : "outline"} nextOutline={next?.outline} plain={plain} small={small} map={state.boxMap} bars={state.bars} path={state.pickPath} />
      </div>
    </div>
  );
}
