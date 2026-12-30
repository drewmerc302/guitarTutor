import { useCallback, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { color, rule, useScale } from "../../design";
import { NeckView, Swatch, type NeckGridOptions } from "../../neck";
import type { MarkerVM } from "@gt/contracts";
import { usePractice, usePracticeFrame, type ExploreCommands, type ExploreState, type PlayFrame } from "../../session";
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
      <path d="M2,12 H21" stroke={color.go} strokeWidth={3} strokeDasharray="5 3" fill="none" />
      <polygon points="30,12 20,6 20,18" fill={color.go} />
    </svg>
  );
}

/** The swatch of one item of the key, in the info row and in the help sheet; nothing for an item with no ink of its own. */
export function KeySwatch({ item }: { item: KeyItem }): ReactNode {
  if (item.faint === true) return <FaintSwatch />;
  if (item.ring === true) return <RingSwatch />;
  if (item.arrow === true) return <ArrowSwatch />;
  if (item.colorKey === undefined || item.role === undefined) return null;
  return <Swatch colorKey={item.colorKey} role={item.role} fingers={item.fingers === true} />;
}

/** The key to the markers, one line in the info row under the neck. */
export function MarkerKey({ state }: { state: ExploreState }): ReactNode {
  const key = keyItems(state);
  // While the drill plays the notes of the lens are in ink alone: the root black, the others white. Triads keep their colors.
  const playing = usePractice((s) => s.playing === "scale") && state.triads === null;
  if (key.length === 0) return null;
  return (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
    <ul className="explore-key" role="list" aria-label="What the markers mean">
      {key.map((item) => (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
        <li key={item.id} role="listitem">
          {playing && item.role !== undefined && item.role !== "root" && item.faint !== true ? <RingSwatch /> : <KeySwatch item={playing && item.id === "colorNote" ? { ...item, ring: false, faint: true, role: "scaleTone", colorKey: "role:scaleTone" } : item} />}
          <span>{item.label}</span>
        </li>
      ))}
      {state.type === "intervals" ? (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
        <li role="listitem">
          <svg data-part="swatch" width={32} height={32} viewBox="-16 -16 32 32" aria-hidden="true" focusable="false">
            <circle r={10.5} fill={color.now} stroke={color.ink} strokeWidth={rule.plain} />
          </svg>
          <span>Sounding now</span>
        </li>
      ) : null}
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
 * The markers while the drill plays: those of the lens where they were, and over them the note that sounds and the one
 * that comes next. A triad's notes keep its color when they sound, so that the three of them are seen to belong together.
 */
function played(state: ExploreState, frame: PlayFrame): readonly MarkerVM[] {
  const cellOf = (m: MarkerVM): string => `${String(m.string)}/${String(m.fret)}`;
  const inks = state.triads === null ? null : new Map(state.markers.map((m) => [cellOf(m), m.colorKey]));
  // A chord struck again and again is its own next one: what sounds is drawn, and not the next stroke under it.
  const sounding = new Set(frame.markers.filter((m) => m.kind === "active").map(cellOf));
  const moving = frame.markers.filter((m) => m.kind !== "context" && !(m.kind === "upcoming" && sounding.has(cellOf(m)))).map((m) => ({ ...m, colorKey: inks?.get(cellOf(m)) ?? m.colorKey }));
  const taken = new Set(moving.map(cellOf));
  const still = state.markers.filter((m) => !taken.has(cellOf(m)));
  // The color notes of a blues box are not in the drill: faint, as the rest of the scale is.
  return [...still.map((m) => (state.colorNotes.includes(m.key) ? { ...m, tier: "dimmed" as const } : m)), ...moving];
}

/** The markers of the notes that are heard just now, after Hear it. */
const litOf = ({ markers, sounding }: Pick<ExploreState, "markers" | "sounding">): ReadonlySet<string> =>
  new Set(markers.filter((m) => sounding.some((c) => c.string === m.string && c.fret === m.fret)).map((m) => m.key));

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
  steady = false,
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
  /** What is on the neck stays as it is while the drill plays: a chord is held, and only the hand that strums moves. */
  steady?: boolean;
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
  const next = state.nextPosition;
  const { markers, sounding } = state;
  const lit = useMemo(() => litOf({ markers, sounding }), [markers, sounding]);
  const plain = useMemo(() => new Set(next?.keys), [next?.keys]);
  const small = useMemo(() => new Set(state.colorNotes), [state.colorNotes]);
  // While the drill plays the neck stays as it is and its notes light on it. A neck shown in part follows the drill, with nothing drawn round the position.
  const playing = usePractice((s) => s.playing === "scale");
  const live = usePracticeFrame((f) => (playing && !steady ? f : null));
  const held = live === null || (live.neck.frets.loFret === state.neck.frets.loFret && live.neck.frets.hiFret === state.neck.frets.hiFret);
  return (
    <div className="explore-neck-area">
      {/* Wider than its room (an upright neck in a narrow window keeps its strings apart): it scrolls across, says so and can be scrolled from the keys. */}
      <div ref={host} className="explore-neck" onPointerDownCapture={paging.onPointerDown} {...(size.width > across + 1 ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}>
        <NeckView
          neck={live === null || held ? state.neck : live.neck}
          markers={live === null ? state.markers : held ? played(state, live) : live.markers}
          strings={live === null ? state.strings : live.strings}
          size={size}
          title={state.title}
          scale={scale}
          mode={live === null ? "explore" : "play"}
          fingers={state.fingerKey}
          openGround={false}
          grid={grid}
          plain={plain}
          small={small}
          lit={lit}
          {...(live === null ? {} : { nowMs: live.nowMs, cut: live.cut, bends: live.bends, vibrato: live.vibrato })}
          {...(held ? { outline: state.position.current?.outline, outlineForm: state.type === "arpeggio" ? ("band" as const) : ("outline" as const), nextOutline: next?.outline, map: state.boxMap, bars: state.bars, path: state.pickPath } : {})}
        />
      </div>
    </div>
  );
}
