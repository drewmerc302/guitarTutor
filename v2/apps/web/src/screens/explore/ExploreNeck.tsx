import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Button, color, useScale } from "../../design";
import { NeckView, Swatch, type NeckGridOptions } from "../../neck";
import { useShell, type ExploreCommands, type ExploreState } from "../../session";
import { endWords, heard, rangeWords } from "./say";
import { drawingSize, fretRoom } from "./size";
import { useSay } from "./Status";
import { useWidth } from "./useMeasure";
import { keyItems } from "./words";

/** What was left of the width of the screen for the neck in the first state: the window less the rail and the margins. */
const FIRST_WIDTH = 860;

/** The last fret the neck is drawn to; the session keeps the window inside it. */
const LAST_FRET = 24;
/** How far the buttons move the frets in view. */
const STEP = 3;

/** A faint note as the key shows it: small, a dotted ring in the faded ink, no ground, as on the neck. */
function FaintSwatch(): ReactNode {
  return (
    <svg data-part="swatch" width={32} height={32} viewBox="-16 -16 32 32" aria-hidden="true" focusable="false">
      <circle r={9} fill="none" stroke={color.faded} strokeWidth={2} strokeDasharray="0.1 4.2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The neck, as tall as its share of the window and as long as the frets need
 * (it scrolls across when the whole neck is in view), with the key to its markers
 * under it.
 */
export function ExploreNeck({
  state,
  commands,
  left,
  between,
}: {
  state: ExploreState;
  commands: ExploreCommands;
  left?: number | undefined;
  /** What is read straight after the neck, before its key and buttons (the result, on a window under about 420 px tall). */
  between?: ReactNode;
}): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const measured = useWidth(host, FIRST_WIDTH);
  // Worked out in the pixels of a window at the UI scale 1 and shown S times larger (CX-09).
  const scale = useScale();
  const width = Math.floor(measured / scale);
  // The shell has the window's size and its class: the screen does not measure the window.
  const height = useShell((s) => Math.floor(s.window.height / scale));
  // On a desk the whole neck fits the width, with no scrolling sideways (04 section 3, "Shape"); a smaller window lets it run on.
  const desk = useShell((s) => s.layout === "desk");
  // The strings are as far apart as the room left over after the rest of the first screen allows (CX-03).
  const size = useMemo(() => drawingSize(state.neck, width, height, desk, left), [state.neck, width, height, desk, left]);
  // The session frames more frets on a wide neck; it knows no pixels, so it is told how many there is room for. An upright neck keeps its own length.
  const across = useShell((s) => s.window.width);
  const room = state.neck.orientation === "horizontal" ? fretRoom(width, across) : 0;
  useEffect(() => {
    commands.setRoom(room);
  }, [commands, room]);
  // Sounding a note is a command of its own each time, looked up when it is pressed.
  const { loFret, hiFret } = state.neck.frets;
  const say = useSay();
  const grid = useMemo<NeckGridOptions>(
    () => ({
      onPlay: (string, fret) => commands.auditionNote(string, fret),
      picked: state.designer.active ? state.designer.notes : undefined,
      pan: { loFret, maxFret: LAST_FRET, onPan: commands.dragViewport, onEnd: (end) => say(() => heard(endWords(end))) },
    }),
    [commands, say, state.designer.active, state.designer.notes, loFret],
  );
  const overlay = useMemo(
    () => (state.overlay === null ? undefined : { membership: state.membership, names: { a: state.detail.title, b: state.overlay.title } }),
    [state.overlay, state.membership, state.detail.title],
  );
  const key = keyItems(state);
  /** The frets now in view, or the end of the neck when there is no further to go. */
  const move = (by: -1 | 1): void => {
    const width = hiFret - loFret;
    const to = Math.min(Math.max(0, loFret + by * STEP), LAST_FRET - width);
    if (to === loFret) {
      say(() => heard(endWords(by > 0 ? "high" : "low")));
      return;
    }
    commands.dragViewport(to);
    say((s) => heard(rangeWords(s.neck.frets.loFret, s.neck.frets.hiFret, LAST_FRET)));
  };
  return (
    <div className="explore-neck-area">
      {/* Wider than its room (an upright neck in a narrow window keeps its strings apart): it scrolls across, says so and can be scrolled from the keys. */}
      <div ref={host} className="explore-neck" {...(size.width > width ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}>
        <NeckView neck={state.neck} markers={state.markers} strings={state.strings} size={size} title={state.title} scale={scale} mode="explore" grid={grid} overlay={overlay} outline={state.position.current?.outline} />
      </div>
      {between}
      <div className="explore-under">
        {key.length === 0 ? null : (
          <ul className="explore-key" aria-label="What the markers mean">
            {key.map((item) => (
              <li key={item.id}>
                {item.faint === true ? <FaintSwatch /> : <Swatch colorKey={item.colorKey} role={item.role} membership={item.membership} />}
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="explore-move" role="group" aria-label="Frets in view">
          <Button aria-disabled={loFret <= 0 ? true : undefined} onClick={() => move(-1)}>
            Lower frets
          </Button>
          <Button aria-disabled={hiFret >= LAST_FRET ? true : undefined} onClick={() => move(1)}>
            Higher frets
          </Button>
        </div>
        {size.width > width ? <p className="explore-scroll">Scroll across for the rest of the neck.</p> : null}
      </div>
    </div>
  );
}
