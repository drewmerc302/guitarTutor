import type { ReactNode } from "react";
import { Button } from "../design";
import { setVolume, useVolume, VOLUME_STEP, type Screen } from "../session";
import { APP_NAME, PLACES } from "./words";

interface Props {
  /** The screen on show, or `null` on the start page, where no place is marked as the current one. */
  screen: Screen | null;
  /** Something moved the player to another screen: the shell puts the focus where it begins. */
  onGo(): void;
  onSettings(): void;
}

/** The four destinations as real links, each a place; the current one is marked by a 3 px bar, a heavier weight and `aria-current`, never by a fill or by color alone (DX-03). */
export function Places({ screen, onGo }: { screen: Screen | null; onGo(): void }): ReactNode {
  return (
    <nav aria-label="Main" className="shell-nav">
      <ul>
        {PLACES.map((place) => (
          <li key={place.screen}>
            <a href={`#/${place.screen}`} data-control="place" data-name={place.name} aria-current={screen === place.screen ? "page" : undefined} onClick={onGo}>
              {place.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The app's volume. It draws itself, so that dragging it draws nothing else. A bar with no room for it leaves it out; Settings has it too. */
function Volume(): ReactNode {
  const volume = useVolume();
  return (
    // Not a label: a click on one would give the slider the focus again.
    <div className="shell-volume">
      <span>Volume</span>
      <input data-control="field" type="range" min={0} max={100} step={VOLUME_STEP} value={volume} aria-label="Volume" aria-valuetext={`${volume}%`} onChange={(e) => setVolume(Number(e.target.value))}
        // A pointer lets go of the focus, so that Space, the arrows and the pedal reach the player again; the keyboard keeps it.
        onPointerUp={(e) => e.currentTarget.blur()}
        onPointerCancel={(e) => e.currentTarget.blur()}
      />
      <span className="shell-volume-figure" aria-hidden="true">
        {volume}%
      </span>
    </div>
  );
}

/**
 * The top bar (UX-02a, DX-02, DX-03): the four places, the volume and Settings, in one charcoal row of 44 px with a mouse and 52 on touch,
 * the same on every window (DX-01), that never shifts
 * and is the same on every screen. The wordmark is a link to the start page (UX-05a). A window too narrow for it never gets
 * here: it is shown the one screen of CX-07 instead.
 */
export function TopBar({ screen, onGo, onSettings }: Props): ReactNode {
  return (
    <header className="shell-top">
      <a className="shell-wordmark" data-control="place" href="#/start" aria-current={screen === null ? "page" : undefined} onClick={onGo}>
        {APP_NAME}
      </a>
      <Places screen={screen} onGo={onGo} />
      <Volume />
      <Button aria-haspopup="dialog" onClick={onSettings}>
        Settings
      </Button>
    </header>
  );
}
