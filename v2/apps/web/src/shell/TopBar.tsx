import type { PointerEvent, ReactNode } from "react";
import { Button } from "../design";
import { BALANCE_STEP, balanceWords, setBalance, setVolume, useBalance, usePlay, useShell, useVolume, VOLUME_STEP, type Screen } from "../session";
import { askToInstall, useInstallWay } from "./install";
import { APP_NAME, PLACES } from "./words";

interface Props {
  /** The place on show. */
  screen: Screen;
  /** Something moved the player to another screen: the shell puts the focus where it begins. */
  onGo(): void;
  onSettings(): void;
  /** Shows how the site is made an app, where the browser cannot ask. */
  onInstall(): void;
}

/** The destinations as real links, each a place; the current one is marked by a 3 px bar, a heavier weight and `aria-current`, never by a fill or by color alone (DX-03). */
export function Places({ screen, onGo }: { screen: Screen; onGo(): void }): ReactNode {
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

/** A pointer lets go of the focus, so that Space, the arrows and the pedal reach the player again; the keyboard keeps it. */
const LET_GO = {
  onPointerUp: (e: PointerEvent<HTMLElement>) => e.currentTarget.blur(),
  onPointerCancel: (e: PointerEvent<HTMLElement>) => e.currentTarget.blur(),
};

/** My part against the band, while a song that has other tracks is on the screen. A bar with no room for both leaves the volume out and not this. */
function Balance(): ReactNode {
  const balance = useBalance();
  const playing = useShell((s) => s.screen) === "play";
  const band = usePlay((s) => s.band);
  if (!playing || !band) return null;
  return (
    <div className="shell-volume shell-balance">
      <span aria-hidden="true">My part</span>
      <input data-control="field" type="range" min={0} max={100} step={BALANCE_STEP} value={balance} aria-label="My part or the band" aria-valuetext={balanceWords(balance)} onChange={(e) => setBalance(Number(e.target.value))} {...LET_GO} />
      <span aria-hidden="true">Band</span>
    </div>
  );
}

/** The app's volume. It draws itself, so that dragging it draws nothing else. A bar with no room for it leaves it out; Settings has it too. */
function Volume(): ReactNode {
  const volume = useVolume();
  return (
    // Not a label: a click on one would give the slider the focus again.
    <div className="shell-volume">
      <span>Volume</span>
      <input data-control="field" type="range" min={0} max={100} step={VOLUME_STEP} value={volume} aria-label="Volume" aria-valuetext={`${volume}%`} onChange={(e) => setVolume(Number(e.target.value))} {...LET_GO} />
      <span className="shell-volume-figure" aria-hidden="true">
        {volume}%
      </span>
    </div>
  );
}

/** Makes the site an app of this device. Not there in the app itself, nor where a page cannot know of a way. */
function Install({ onSteps }: { onSteps(): void }): ReactNode {
  const way = useInstallWay();
  if (way === null) return null;
  return (
    <Button aria-haspopup={way === "steps" ? "dialog" : undefined} onClick={way === "steps" ? onSteps : askToInstall}>
      Install app
    </Button>
  );
}

/**
 * The top bar (UX-02a, DX-02, DX-03): the places, the volume, Install app and Settings, in one charcoal row of 44 px with a mouse and 52 on touch,
 * the same on every window (DX-01), that never shifts
 * and is the same on every screen, but for the balance of a song with its band, which stands left of the volume and moves nothing. The wordmark is a link to the page all practice starts from. A window too narrow for it never gets
 * here: it is shown the one screen of CX-07 instead.
 */
export function TopBar({ screen, onGo, onSettings, onInstall }: Props): ReactNode {
  return (
    <header className="shell-top">
      <a className="shell-wordmark" data-control="place" href="#/practice" onClick={onGo}>
        {APP_NAME}
      </a>
      <Places screen={screen} onGo={onGo} />
      <Balance />
      <Volume />
      <Install onSteps={onInstall} />
      <Button aria-haspopup="dialog" onClick={onSettings}>
        Settings
      </Button>
    </header>
  );
}
