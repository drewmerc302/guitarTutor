import type { ReactNode } from "react";
import { Button } from "../design";
import { safeText } from "../design/text";
import type { LayoutClass, Screen } from "../session";
import { APP_NAME, PLACES, placeName } from "./words";

interface Props {
  /** The screen on show, or `null` on the start page, where no place is marked as the current one. */
  screen: Screen | null;
  layout: LayoutClass;
  /** The title of the piece open in Play, which the phone strip shows in place of the word Play. */
  piece: string | null;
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

/** What the phone strip says: the app's name on the start page, the open piece in Play, else the name of the screen. */
const stripName = (screen: Screen | null, piece: string | null): string =>
  screen === null ? APP_NAME : screen === "play" && piece !== null && piece !== "" ? safeText(piece, 300) : placeName(screen);

/**
 * The top bar (UX-02a): the four places and Settings, in one row of 60 px that never wraps, never shifts and is the
 * same on every screen. The wordmark is a link to the start page (UX-05a). On a phone the places are the bottom bar, and the
 * strip holds the screen's name, or the open piece's title in Play (UX-12m), and Settings.
 */
export function TopBar({ screen, layout, piece, onGo, onSettings }: Props): ReactNode {
  const hand = layout === "hand";
  return (
    <header className="shell-top">
      {hand ? (
        <span className="shell-title">
          <bdi>{stripName(screen, piece)}</bdi>
        </span>
      ) : (
        <a className="shell-wordmark" data-control="place" href="#/start" aria-current={screen === null ? "page" : undefined} onClick={onGo}>
          {APP_NAME}
        </a>
      )}
      {hand ? null : <Places screen={screen} onGo={onGo} />}
      <Button aria-haspopup="dialog" onClick={onSettings}>
        Settings
      </Button>
    </header>
  );
}
