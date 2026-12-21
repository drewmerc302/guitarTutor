import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button } from "../design";
import { Sheet, Toast } from "../parts";
import { focusOf, usePlay, useShell, type Screen } from "../session";
import { ScreenBoundary } from "./Boundary";
import { ContextBar, type Which } from "./ContextBar";
import { KeyList } from "./KeyList";
import { KeyPicker, LabelPicker, TuningPicker } from "./Pickers";
import { Settings } from "./Settings";
import { behindSheet, wantsKeyList } from "./keys";
import { PLACES, pageTitle, placeName } from "./words";
import "./shell.css";

type Open = Which | "settings" | "keys";

const TITLES: Record<Open, string> = {
  key: "Key",
  tuning: "Tuning and capo",
  labels: "Labels",
  context: "Key, tuning and labels",
  settings: "Settings",
  keys: "Hands-free keys",
};

/** The four destinations as real links; the current one is marked by a bar and by `aria-current`, not by colour. */
function Places({ screen, onGo }: { screen: Screen; onGo(): void }): ReactNode {
  return (
    <nav aria-label="Main" className="shell-nav">
      <ul>
        {PLACES.map((place) => (
          <li key={place.screen}>
            <a href={`#/${place.screen}`} aria-current={screen === place.screen ? "page" : undefined} onClick={onGo}>
              {place.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The hands-free keys belong to the session, which the app frame attaches to the
 * page. What this adds: nothing reaches them behind an open sheet, and "?" shows the list.
 */
function useKeyGuard(showKeys: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (behindSheet(document)) {
        // The page's own listener is further out: this one stops the key short of it.
        event.stopPropagation();
        return;
      }
      const { key, repeat, ctrlKey, altKey, metaKey } = event;
      if (wantsKeyList({ key, repeat, modified: ctrlKey || altKey || metaKey, focus: focusOf(event.target) })) {
        event.preventDefault();
        showKeys();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showKeys]);
}

/** The navigation, the context bar and the settings round one screen, and the one place messages show. */
export function Shell({ children }: { readonly children: ReactNode }): ReactNode {
  const { state, commands } = useShell();
  const song = usePlay((s) => s.nowPlaying?.title ?? null);
  const stage = usePlay((s) => s.stage);
  const { screen, layout, context } = state;
  const bare = screen === "play" && stage;
  const hand = layout === "hand";
  const [open, setOpen] = useState<Open | null>(null);
  const close = (): void => setOpen(null);
  const showKeys = useCallback((): void => setOpen("keys"), []);

  useEffect(() => {
    document.title = pageTitle(screen, song);
  }, [screen, song]);

  // Moving on puts the focus on the new screen's heading; an address typed in or a back button does the same.
  const main = useRef<HTMLElement>(null);
  const moved = useRef(false);
  const [heading, setHeading] = useState(false);
  useEffect(() => {
    const note = (): void => void (moved.current = true);
    window.addEventListener("hashchange", note);
    return () => window.removeEventListener("hashchange", note);
  }, []);
  useLayoutEffect(() => {
    const el = main.current;
    if (el === null) return;
    const theirs = el.querySelector<HTMLElement>("h1:not([data-shell-heading])");
    setHeading(theirs === null);
    if (!moved.current) return;
    moved.current = false;
    const target = theirs ?? el.querySelector<HTMLElement>("h1") ?? el;
    if (target !== el) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [screen, bare]);

  useKeyGuard(showKeys);

  // Stage hides the chrome. A focus that was in it would fall to the page: it is kept in the screen, and given back when the chrome returns.
  const wasBare = useRef(false);
  useLayoutEffect(() => {
    if (bare === wasBare.current) return;
    wasBare.current = bare;
    const el = main.current;
    const active = document.activeElement;
    if (el === null || (active !== null && active !== document.body && el.contains(active))) return;
    // Leaving Stage: the button that was pressed is gone as well, so the heading is the place to stand.
    const target = bare ? el : el.querySelector<HTMLElement>("h1:not([data-shell-heading])") ?? el;
    if (target !== el) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [bare]);

  const skip = (event: MouseEvent): void => {
    event.preventDefault();
    main.current?.focus();
  };
  const places = <Places screen={screen} onGo={() => void (moved.current = true)} />;
  const oneLine = hand || layout === "hand-landscape";
  const bar = <ContextBar context={context} oneLine={oneLine} showLens={screen !== "play"} onPick={setOpen} />;
  const settings = (
    <Button aria-haspopup="dialog" onClick={() => setOpen("settings")}>
      Settings
    </Button>
  );
  const sheetFrom = hand ? "bottom" : "side";
  const picking = open === "key" || open === "tuning" || open === "labels" || open === "context" ? open : null;

  return (
    <div className="op shell" data-layout={layout}>
      <a className="shell-skip" href={`#/${screen}`} onClick={skip}>
        Skip to the screen
      </a>
      {bare ? null : (
      <header className="shell-top">
        {hand ? null : places}
        {bar}
        {settings}
      </header>
      )}
      {state.storageNotice === null ? null : <p className="shell-notice">{state.storageNotice}</p>}
      {state.sound === "locked" ? (
        <p className="shell-notice shell-sound">
          Sound is off until you tap.
          <Button onClick={commands.unlockSound}>Turn sound on</Button>
        </p>
      ) : null}
      <main ref={main} tabIndex={-1} className="shell-main">
        {heading ? (
          <h1 data-shell-heading="" className="shell-hidden">
            {placeName(screen)}
          </h1>
        ) : null}
        <ScreenBoundary key={screen} screen={screen}>
          {children}
        </ScreenBoundary>
      </main>
      {hand && !bare ? <div className="shell-bottom">{places}</div> : null}
      <Toast message={state.toast} />
      <Sheet open={picking !== null} onClose={close} title={picking === null ? "" : TITLES[picking]} from={sheetFrom}>
        {picking === "key" || picking === "context" ? <KeyPicker /> : null}
        {picking === "tuning" || picking === "context" ? <TuningPicker /> : null}
        {picking === "labels" || picking === "context" ? <LabelPicker /> : null}
      </Sheet>
      <Sheet open={open === "settings"} onClose={close} title={TITLES.settings} from={sheetFrom}>
        <Settings />
      </Sheet>
      <Sheet open={open === "keys"} onClose={close} title={TITLES.keys} from={sheetFrom}>
        <KeyList map={state.keyMap} level={3} />
      </Sheet>
    </div>
  );
}
