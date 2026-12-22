import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Button, TextLink } from "../design";
import { Sheet, Toast } from "../parts";
import { focusOf, noteMs, toastMs, usePlay, useShell, type Screen } from "../session";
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

/** The four destinations as real links, each a place; the current one is marked by a bar and by `aria-current`, not by color. */
function Places({ screen, onGo }: { screen: Screen; onGo(): void }): ReactNode {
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
 * The hands-free keys belong to the session, which the app frame attaches to the
 * page. What this adds: nothing reaches them behind an open sheet, and "?" shows the list.
 */
function useKeyGuard(showKeys: () => void, letters: boolean): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (behindSheet(document)) {
        // The page's own listener is further out: this one stops the key short of it.
        event.stopPropagation();
        return;
      }
      const { key, repeat, ctrlKey, altKey, metaKey } = event;
      if (wantsKeyList({ key, repeat, modified: ctrlKey || altKey || metaKey, focus: focusOf(event.target), letters })) {
        event.preventDefault();
        showKeys();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [showKeys, letters]);
}

/** Set by any change of address after the page was loaded: a shell that is mounted later has been moved to, so it takes the focus. */
let navigated = false;
if (typeof window !== "undefined") window.addEventListener("hashchange", () => void (navigated = true));

/** A text after a moment: a live region that is filled the instant it is mounted is missed by some screen readers. */
function useLater(text: string | null, ms = 500): string | null {
  const [later, setLater] = useState<string | null>(null);
  useEffect(() => {
    if (text === null) return undefined;
    const timer = setTimeout(() => setLater(text), ms);
    return () => clearTimeout(timer);
  }, [text, ms]);
  return text === null ? null : later;
}

/** The navigation, the context bar and the settings round one screen, and the one place messages show. */
export function Shell({ children, route }: { readonly children: ReactNode; readonly route?: Screen }): ReactNode {
  const { state, commands } = useShell();
  const song = usePlay((s) => s.nowPlaying?.title ?? null);
  const stage = usePlay((s) => s.stage);
  const { screen, layout, context } = state;
  /** The screen of the address: it is ahead of the session for a moment when the screen is changed. */
  const shown = route ?? screen;
  const noticeLater = useLater(state.storageNotice);
  const bare = screen === "play" && stage;
  const hand = layout === "hand";
  const [open, setOpen] = useState<Open | null>(null);
  const close = (): void => setOpen(null);
  const showKeys = useCallback((): void => setOpen("keys"), []);

  useEffect(() => {
    document.title = pageTitle(screen, song);
  }, [screen, song]);

  // Moving on puts the focus on the new screen's heading, or on the screen itself when it has none; an address typed in or a back button does the same.
  const main = useRef<HTMLElement>(null);
  const moved = useRef(navigated);
  const lastScreen = useRef<Screen | null>(null);
  const [heading, setHeading] = useState(false);
  useEffect(() => {
    const note = (): void => void (moved.current = true);
    window.addEventListener("hashchange", note);
    return () => window.removeEventListener("hashchange", note);
  }, []);
  /** Finds out whether the screen brings an h1, and puts the focus where the screen begins. */
  const settle = useCallback((focus: boolean): void => {
    const el = main.current;
    if (el === null) return;
    const theirs = el.querySelector<HTMLElement>("h1:not([data-shell-heading])");
    setHeading(theirs === null);
    if (!focus) return;
    const target = theirs ?? el;
    if (target !== el) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, []);
  useLayoutEffect(() => {
    // A change of address that leaves the screen as it is has done its work: it must not take the focus later.
    const changed = lastScreen.current !== screen;
    lastScreen.current = screen;
    const go = changed && moved.current;
    moved.current = false;
    settle(go);
  }, [screen, bare, settle]);

  const letters = state.settings.shortcutKeys === "all";
  useKeyGuard(showKeys, letters);

  // The sound line goes when the sound comes: a focus that was on its button goes to Play's button, or to the screen.
  const locked = state.sound === "locked";
  const soundLater = useLater(locked ? "Sound is off until you tap." : null);
  const [wasLocked, setWasLocked] = useState(locked);
  const [lostFocus, setLostFocus] = useState(false);
  if (wasLocked !== locked) {
    setWasLocked(locked);
    setLostFocus(wasLocked && document.activeElement?.closest(".shell-sound") != null);
  }
  useLayoutEffect(() => {
    if (!lostFocus) return;
    setLostFocus(false);
    const el = main.current;
    const play = [...(el?.querySelectorAll("button") ?? [])].find((b) => b.textContent.trim() === "Play" || b.textContent.trim() === "Pause");
    (play ?? el)?.focus({ preventScroll: true });
  }, [lostFocus]);

  // Stage hides the chrome. A focus that was in it would fall to the page, so it is kept in the screen; and the button that left
  // Stage is gone with the Stage screen, so the heading is where to stand then. A page with nothing focused is left as it is.
  const [wasBare, setWasBare] = useState(bare);
  const [carry, setCarry] = useState(false);
  if (wasBare !== bare) {
    setWasBare(bare);
    setCarry(!bare || document.activeElement?.closest(".shell-top, .shell-bottom, .shell-notes") != null);
  }
  useLayoutEffect(() => {
    if (!carry) return;
    setCarry(false);
    const el = main.current;
    const active = document.activeElement;
    if (el === null || (active !== null && active !== document.body)) return;
    const target = bare ? el : el.querySelector<HTMLElement>("h1:not([data-shell-heading])") ?? el;
    if (target !== el) target.tabIndex = -1;
    target.focus({ preventScroll: true });
  }, [carry, bare]);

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
      <div className="shell-skip">
        <TextLink href={`#/${screen}`} onClick={skip}>
          Skip to the screen
        </TextLink>
      </div>
      {/* Early in the page, so that Undo is one of the first things a keyboard reaches; it is drawn over everything whatever its place. */}
      <Toast
        message={state.toast}
        ms={state.toast === null ? undefined : state.toast.undo === true ? noteMs(state.toast.text) : toastMs(state.toast.text)}
        onUndo={() => void commands.undoToast()}
        onHold={commands.holdToast}
      />
      {bare ? null : (
      <header className="shell-top">
        {hand ? null : places}
        {bar}
        {settings}
      </header>
      )}
      <div className={locked ? "shell-notes shell-sound" : "shell-notes"} data-on={locked || state.storageNotice !== null ? "" : undefined}>
        {/* Always on the page, so that what is put into it is read out; the button is a control and stays outside. */}
        <div>
          {state.storageNotice === null ? null : <p className="shell-notice">{state.storageNotice}</p>}
          {locked ? <p>Sound is off until you tap.</p> : null}
        </div>
        {locked ? <Button onClick={commands.unlockSound}>Turn sound on</Button> : null}
        {/* The lasting lines are shown at once as plain text and said a moment later from here; passing news has a region of its own. */}
        <div role="status" className="shell-says shell-hidden">
          {noticeLater === null ? null : <p>{noticeLater}</p>}
          {soundLater === null ? null : <p>{soundLater}</p>}
        </div>
        <div role="status" className="shell-news shell-hidden">
          {state.said === null ? null : <span key={state.said.id}>{state.said.text}</span>}
        </div>
      </div>
      <main ref={main} tabIndex={-1} className="shell-main">
        {heading ? (
          <h1 data-shell-heading="" className="shell-hidden">
            {placeName(screen)}
          </h1>
        ) : null}
        <ScreenBoundary key={shown} screen={shown} onRecovered={() => settle(true)}>
          {children}
        </ScreenBoundary>
      </main>
      {hand && !bare ? <div className="shell-bottom">{places}</div> : null}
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
