import type { ReactNode } from "react";
import { Button } from "../design";
import type { Screen } from "../session";
import { APP_NAME, PLACES } from "./words";

interface Props {
  /** The screen on show, or `null` on the start page, where no place is marked as the current one. */
  screen: Screen | null;
  /** Something moved the player to another screen: the shell puts the focus where it begins. */
  onGo(): void;
  onSettings(): void;
}

/** The four destinations as real links, each a place; the current one is marked by a heavy bar and by `aria-current`, never by a fill or by color. */
export function Places({ screen, onGo }: { screen: Screen | null; onGo(): void }): ReactNode {
  return (
    <nav aria-label="Main" className="shell-nav">
      <ul>
        {PLACES.map((place) => (
          <li key={place.screen}>
            <a href={`#/${place.screen}`} data-control="place" aria-current={screen === place.screen ? "page" : undefined} onClick={onGo}>
              {place.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The top bar (UX-02a): the four places and Settings, in one row of 60 px times the UI scale that never wraps, never shifts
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
      <Button aria-haspopup="dialog" onClick={onSettings}>
        Settings
      </Button>
    </header>
  );
}
