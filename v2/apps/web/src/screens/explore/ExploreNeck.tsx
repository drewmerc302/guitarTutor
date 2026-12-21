import { useMemo, useRef, type ReactNode } from "react";
import { NeckView, Swatch, type NeckGridOptions } from "../../neck";
import type { ExploreCommands, ExploreState } from "../../session";
import { drawingSize } from "./size";
import { useWidth, useWindowHeight } from "./useMeasure";
import { keyItems } from "./words";

/** What was left of the width of the screen for the neck in the first state: the window less the rail and the margins. */
const FIRST_WIDTH = 860;

/**
 * The neck, as tall as its share of the window and as long as the frets need
 * (it scrolls across when the whole neck is in view), with the key to its markers
 * under it.
 */
export function ExploreNeck({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const host = useRef<HTMLDivElement>(null);
  const width = useWidth(host, FIRST_WIDTH);
  const height = useWindowHeight();
  const size = useMemo(() => drawingSize(state.neck, width, height), [state.neck, width, height]);
  // Sounding a note is a command of its own each time, looked up when it is pressed.
  const grid = useMemo<NeckGridOptions>(
    () => ({ onPlay: (string, fret) => commands.auditionNote(string, fret), picked: state.designer.active ? state.designer.notes : undefined }),
    [commands, state.designer.active, state.designer.notes],
  );
  const overlay = useMemo(
    () => (state.overlay === null ? undefined : { membership: state.membership, names: { a: state.detail.title, b: state.overlay.title } }),
    [state.overlay, state.membership, state.detail.title],
  );
  const key = keyItems(state);
  return (
    <div className="explore-neck-area">
      <div ref={host} className="explore-neck">
        <NeckView neck={state.neck} markers={state.markers} strings={state.strings} size={size} title={state.title} mode="explore" grid={grid} overlay={overlay} />
      </div>
      <div className="explore-under">
        {key.length === 0 ? null : (
          <ul className="explore-key" aria-label="What the markers mean">
            {key.map((item) => (
              <li key={item.id}>
                <Swatch colorKey={item.colorKey} role={item.role} membership={item.membership} />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        )}
        {size.width > width ? <p className="explore-scroll">Scroll across for the rest of the neck.</p> : null}
      </div>
    </div>
  );
}
