import type { ReactNode } from "react";
import { Button } from "../design";
import type { LayoutClass, Screen } from "../session";
import { APP_NAME, PLACES, placeName } from "./words";

interface Props {
  screen: Screen;
  layout: LayoutClass;
  /** Something moved the player to another screen: the shell puts the focus where it begins. */
  onGo(): void;
  onSettings(): void;
}

/** The four destinations as real links, each a place; the current one is marked by a heavy bar and by `aria-current`, never by a fill or by color. */
export function Places({ screen, onGo }: { screen: Screen; onGo(): void }): ReactNode {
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
 * The top bar (UX-02a): the four places and Settings, in one row of 60 px that never wraps, never shifts and is the
 * same on every screen. On a phone the places are the bottom bar, and the strip holds the screen's name and Settings.
 */
export function TopBar({ screen, layout, onGo, onSettings }: Props): ReactNode {
  const hand = layout === "hand";
  return (
    <header className="shell-top">
      {hand ? <span className="shell-title">{placeName(screen)}</span> : <span className="shell-wordmark">{APP_NAME}</span>}
      {hand ? null : <Places screen={screen} onGo={onGo} />}
      <Button aria-haspopup="dialog" onClick={onSettings}>
        Settings
      </Button>
    </header>
  );
}
