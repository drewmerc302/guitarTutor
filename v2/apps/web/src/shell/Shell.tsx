import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { Button, TextLink } from "../design";
import { Sheet, Toast } from "../parts";
import { focusOf, noteMs, toastMs, useCommands, usePlay, usePractice, useShell, type Screen } from "../session";
import { BestAsApp, useAppOffer } from "./BestAsApp";
import { ScreenBoundary } from "./Boundary";
import { BackupSheet } from "./Backup";
import { InstallSteps } from "./InstallSteps";
import { KeyList } from "./KeyList";
import { LookPanel } from "./Looks";
import { TurnSideways } from "./Narrow";
import { Settings } from "./Settings";
import { behindSheet, wantsKeyList, wantsUndo } from "./keys";
import { TopBar } from "./TopBar";
import { Upright } from "./Upright";
import { pageTitle, placeName, placeOf } from "./words";
import "./shell.css";

type Open = "keys" | "install";

const TITLES: Record<Open | "settings" | "backup", string> = {
  settings: "Settings",
  backup: "Back up or restore",
  keys: "Hands-free keys",
  install: "Install as an app",
};

/**
 * The hands-free keys belong to the session, which the app frame attaches to the
 * page. What this adds: nothing reaches them behind an open sheet, "?" shows the list, and Alt+Z undoes the Added note while it shows.
 */
function useKeyGuard(showKeys: () => void, letters: boolean, undo: (() => void) | null): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      // The Added note's Undo from anywhere on the page, also behind a sheet, where the note is shown too.
      if (undo !== null && wantsUndo(event)) {
        event.preventDefault();
        event.stopPropagation();
        undo();
        return;
      }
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
  }, [showKeys, letters, undo]);
}

/** Set by any change of address after the page was loaded: a shell that is mounted later has been moved to, so it takes the focus. */
let navigated = false;
if (typeof window !== "undefined") window.addEventListener("hashchange", () => void (navigated = true));

/** What the short window's notice says (CX-08). */
const SHORT_NOTICE = "Best viewed on a tablet or computer. Everything works here too.";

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

/** The navigation, the context bar and the settings round one screen, and the one place messages show; under 600 px wide, the one screen of CX-07 instead. */
export function Shell(props: { readonly children: ReactNode; readonly route?: Screen; /** The page in the address, where a screen has more than one. */ readonly place?: string }): ReactNode {
  const narrow = useShell((s) => s.layout === "narrow");
  const commands = useCommands();
  const wasNarrow = useRef(false);
  const from = useRef<{ focus: Element | null; title: string }>({ focus: null, title: "" });
  // The app stays mounted behind the narrow screen, hidden and inert, so that turning a phone upright and back keeps the place, the
  // loop, the lens, the focus and an open sheet. What it was doing stops: nothing plays behind a screen that says to turn the phone.
  useLayoutEffect(() => {
    if (narrow === wasNarrow.current) return;
    wasNarrow.current = narrow;
    if (narrow) {
      const active = document.activeElement;
      from.current = { focus: active === document.body ? null : active, title: document.title };
      commands.play.pause();
      commands.practice.stop();
    } else {
      document.title = from.current.title;
      const back = from.current.focus;
      if (back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
      from.current = { focus: null, title: "" };
    }
  }, [narrow, commands]);
  return (
    <>
      {narrow ? <TurnSideways /> : null}
      <div data-part="app-kept" hidden={narrow} inert={narrow}>
        <Framed {...props} />
      </div>
      <BestAsApp />
    </>
  );
}

function Framed({ children, route, place: page }: { readonly children: ReactNode; readonly route?: Screen; /** The page in the address, where a screen has more than one. */ readonly place?: string }): ReactNode {
  const { state, commands } = useShell();
  const playing = usePlay((s) => s.nowPlaying?.title ?? null);
  const strummed = usePractice((s) => s.strumming.progression.song?.title ?? null);
  const stage = usePlay((s) => s.stage);
  const { screen, layout } = state;
  /** The screen of the address: it is ahead of the session for a moment when the screen is changed. */
  const shown = route ?? screen;
  const offered = useAppOffer();
  const bare = screen === "play" && stage;
  // One condition for the line and for what is said of it: Stage hides the line, so it is not announced there either.
  const restored = state.restored !== null && !bare && state.restored.screen === screen ? state.restored.text : null;
  const noticeLater = useLater(state.storageNotice);
  const shortLater = useLater(state.shortNotice && !bare ? SHORT_NOTICE : null);
  const [open, setOpen] = useState<Open | null>(null);
  const close = (): void => setOpen(null);
  const showKeys = useCallback((): void => setOpen("keys"), []);
  const closeSettings = commands.closeSettings;
  // The note after an add sits under the bar. On a phone it would cover the screen's own heading, so the screen is held down by its height while it shows.
  const noted = state.toast?.undo === true && !bare && layout !== "stand" && layout !== "desk";
  const [noteHeight, setNoteHeight] = useState(0);

  useLayoutEffect(() => {
    if (!noted) {
      setNoteHeight(0);
      return;
    }
    const el = document.querySelector<HTMLElement>(".op-note");
    if (el === null) return;
    const measure = (): void => setNoteHeight(Math.ceil(el.getBoundingClientRect().height));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [noted, state.toast?.id]);

  useEffect(() => {
    // A song is named on its own page only: the player keeps its song open behind the other pages.
    const sheet = page === "practice/songs";
    document.title = pageTitle(sheet ? "library" : page === "progress" ? page : screen, sheet ? strummed : screen === "play" ? playing : null);
  }, [screen, page, playing, strummed]);

  // Moving on puts the focus on the new screen's heading, or on the screen itself when it has none; an address typed in or a back button does the same.
  const main = useRef<HTMLElement>(null);
  const moved = useRef(navigated);
  const lastScreen = useRef<string | null>(null);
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
    const place = page ?? screen;
    const changed = lastScreen.current !== place;
    lastScreen.current = place;
    const go = changed && moved.current;
    moved.current = false;
    settle(go);
  }, [screen, page, bare, settle]);

  const letters = state.settings.shortcutKeys === "all";
  const undoNote = state.toast?.undo === true;
  const undo = useCallback((): void => void commands.undoToast(), [commands]);
  useKeyGuard(showKeys, letters, undoNote ? undo : null);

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
    setCarry(!bare || document.activeElement?.closest(".shell-top, .shell-notes, .shell-short") != null);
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
  const current = placeOf(shown, page);
  // What the app opened on after a bare address is said a moment after it is there, and the buttons that answer it hand the focus to the screen.
  const restoredLater = useLater(restored);
  const answered = (): void => main.current?.focus({ preventScroll: true });

  return (
    <div className="op shell" data-layout={layout} data-noted={noted && noteHeight > 0 ? "" : undefined} style={noted && noteHeight > 0 ? ({ "--shell-note": `${String(noteHeight)}px` } as CSSProperties) : undefined}>
      <div className="shell-skip">
        <TextLink href={`#/${page ?? screen}`} onClick={skip}>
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
      <TopBar place={current} onGo={() => void (moved.current = true)} onSettings={commands.openSettings} onInstall={() => setOpen("install")} />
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
          {restoredLater === null ? null : <p>{restoredLater}</p>}
          {shortLater === null ? null : <p>{shortLater}</p>}
        </div>
        <div role="status" className="shell-news shell-hidden">
          {state.said === null ? null : <span key={state.said.id}>{state.said.text}</span>}
        </div>
      </div>
      {state.shortNotice && !bare ? (
        <div className="shell-short" data-part="short-notice">
          <p>{SHORT_NOTICE}</p>
          <Button
            onClick={() => {
              commands.dismissShortNotice();
              answered();
            }}
          >
            Got it
          </Button>
        </div>
      ) : null}
      {restored === null ? null : (
        <div className="shell-restored">
          <p>{restored}</p>
          <Button
            onClick={() => {
              commands.startOver();
              answered();
            }}
          >
            Start over
          </Button>
          <Button
            onClick={() => {
              commands.dismissRestored();
              answered();
            }}
          >
            Got it
          </Button>
        </div>
      )}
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
      <LookPanel />
      <Sheet open={state.settingsOpen} onClose={closeSettings} title={TITLES.settings} from="side">
        <Settings />
      </Sheet>
      <Sheet open={state.backupOpen} onClose={commands.closeBackup} title={TITLES.backup} from="side">
        <BackupSheet />
      </Sheet>
      <Sheet open={open === "keys"} onClose={close} title={TITLES.keys} from="side">
        <KeyList map={state.keyMap} level={3} />
      </Sheet>
      <Sheet open={open === "install"} onClose={close} title={TITLES.install} from="side">
        <InstallSteps />
      </Sheet>
      {/* One thing at a time: that it is best in landscape is said after that it is best as an app. */}
      <Upright off={layout === "narrow" || offered} />
    </div>
  );
}
