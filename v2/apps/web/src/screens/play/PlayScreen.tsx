import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Button, Heading, useDensity, useScale } from "../../design";
import { NO_TRIM, NowNext, trimmedHeight, type RibbonTrim } from "../../parts";
import { leastHeight, uprightLength } from "../../neck";
import { playMost } from "./shape";
import { useLibrary, usePlay, usePlayFrame, useShell } from "../../session";
import { Announcer } from "./Announce";
import { FormGrid, formHeight } from "./FormGrid";
import { Header, MoreNotes } from "./Header";
import { LensRow } from "./LensRow";
import { playBudget } from "./budget";
import { useHeightOf, useMeasure, useRestOfWindow } from "./measure";
import { NeckRegion } from "./NeckRegion";
import { NoSound } from "./NoSound";
import { Pick } from "./Pick";
import { RibbonRegion } from "./RibbonRegion";
import { flagRoom, mapHeight, mapRoom, namesRoom, SongMap } from "./SongMap";
import { NeckOptions, ReportSheet, TrackSheet } from "./Sheets";
import { Tour } from "./Tour";
import { Transport } from "./Transport";
import "./play.css";

/**
 * Nothing open, opening, or not opened: what there is to play (the Library, right here) and how to add a song. A failure is an
 * alert above it; opening is said in the status region above.
 */
function Idle({ status }: { status: "empty" | "loading" | "failed" }): ReactNode {
  const message = usePlay((s) => s.message);
  const library = useLibrary().state.status;
  // A piece that would not open: the first way out that is offered has the focus, not the page.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (status === "failed" && library === "ready") root.current?.querySelector<HTMLElement>(".play-pick-open, [data-add-file]")?.focus();
  }, [status, library]);
  return (
    <div ref={root} className="play play-idle">
      <Heading level={1} ruled>
        Play along
      </Heading>
      {status === "loading" ? null : (
        <>
          {status === "failed" && message !== null ? (
            <p role="alert" className="play-idle-line">
              {message}
            </p>
          ) : null}
          <Pick />
        </>
      )}
    </div>
  );
}

/** Stage: the chords large beside one bar of tab. The bend gauge is in the transport. */
function StageTop(): ReactNode {
  const nowNext = usePlay((s) => s.nowNext);
  const title = usePlay((s) => s.nowPlaying?.title ?? "");
  // A piece that names chords keeps the place of the cards through a bar that names none, so that the tab does not change size.
  const seen = useRef({ title: "", chords: false });
  if (seen.current.title !== title) seen.current = { title, chords: false };
  if (nowNext !== null) seen.current.chords = true;
  return (
    <div className="play-stage-top">
      {/* The screen keeps its heading in Stage, though nothing of the header is shown. */}
      <h1 className="play-hidden">{title}</h1>
      {seen.current.chords ? <div className="play-stage-cards">{nowNext === null ? null : <NowNext vm={nowNext} />}</div> : null}
      <div className="play-stage-ribbon">
        <RibbonRegion form="compact" />
      </div>
    </div>
  );
}

/** Upright the tab keeps one bar of sixteenths across at the least, not a bar and a half, so that it can be drawn larger. */
const UPRIGHT_ACROSS = 384;
/** A control by what it is, not where it is: a turn of the phone may draw it again in another place. */
interface Control {
  tag: string;
  role: string | null;
  label: string | null;
  text: string;
  name: string | null;
  value: string | null;
  /** What the screen calls it (`data-part`): Stay on this shape and Loop are both a checkbox with no name of their own. */
  part: string | null;
}

function controlOf(el: Element): Control {
  return {
    tag: el.tagName,
    role: el.getAttribute("role"),
    label: el.getAttribute("aria-label"),
    text: el.getAttribute("aria-label") === null ? (el.textContent ?? "") : "",
    name: el.getAttribute("name"),
    value: el instanceof HTMLInputElement ? el.value : null,
    part: el.getAttribute("data-part"),
  };
}

/** The control in `root` that is `c`, in whatever place it is drawn now. */
function findControl(root: Element, c: Control): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>(c.tag)) {
    const now = controlOf(el);
    if (now.role === c.role && now.label === c.label && now.text === c.text && now.name === c.name && now.value === c.value && now.part === c.part) return el;
  }
  return null;
}

/** Pixels, at the UI scale 1, between the tab and the neck. */
const GAP = 4;
/** Windows shorter than this (pixels) have the tab trimmed to what its bars need (CX-05). */
const SHORT = 720;
/** Milliseconds of playing with no tap, key or focus before the transport over the neck goes. */
const AWAY_AFTER = 3000;

/**
 * Whether the transport that lies over the neck is put away: after
 * `AWAY_AFTER` of playing with no tap, key or focus, never while it has the
 * focus, and never by itself where the player asks for reduced motion. A tap,
 * a key (not Tab, which moves the focus and brings it back that way) or the
 * focus anywhere brings it back.
 */
function useAway(on: boolean, root: RefObject<HTMLElement | null>): boolean {
  const [away, setAway] = useState(false);
  useEffect(() => {
    setAway(false);
    if (!on) return undefined;
    const still = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let timer: number | undefined;
    const arm = (): void => {
      window.clearTimeout(timer);
      if (still) return;
      timer = window.setTimeout(() => {
        if (root.current?.querySelector(".play-transport")?.contains(document.activeElement) === true) arm();
        else setAway(true);
      }, AWAY_AFTER);
    };
    const wake = (): void => {
      setAway(false);
      arm();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Tab") wake();
    };
    document.addEventListener("pointerdown", wake, true);
    document.addEventListener("keydown", key, true);
    document.addEventListener("focusin", wake, true);
    arm();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", wake, true);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("focusin", wake, true);
    };
  }, [on, root]);
  return away;
}

function Player({ stage }: { stage: boolean }): ReactNode {
  const layout = useShell((s) => s.layout);
  const windowHeight = useShell((s) => s.window.height);
  const [root, fit, bar] = useRestOfWindow<HTMLDivElement>(windowHeight);
  // A phone: upright where the neck stands up; on its side where it lies (also a short window with enlarged text, which takes the phone's class): the neck the full width, the transport over it, the tab when it is asked for.
  const phone = layout === "hand-landscape" && !stage;
  const lying = usePlayFrame((f) => f === null || f.neck.orientation === "horizontal");
  const upright = phone && !lying;
  const landscape = phone && lying;
  const hand = upright || landscape;
  // Read again whenever the page changes height, which enlarged text does: the root's size is what rem are.
  const rootFont = typeof document !== "undefined" ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16;
  // What stands under the window: everything but the tab, the neck and the transport.
  const under = hand;
  // The layout of DX-09: one info row, the tab, the neck, the chords bar by bar and one row of controls fit the window, the controls lowest.
  const flow = !stage && !hand;
  const [more, setMore] = useState<HTMLElement | null>(null);
  const [tab, setTab] = useState(false);
  const showTab = useRef<HTMLButtonElement>(null);
  const hideTab = useRef<HTMLButtonElement>(null);
  const askedBy = useRef<"button" | "swipe" | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const looped = usePlay((s) => s.transport?.loop != null);
  const playing = usePlay((s) => s.transport?.playing ?? false);
  const loopButton = useRef<HTMLElement>(null);
  const [options, setOptions] = useState(false);
  const [report, setReport] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const away = useAway(landscape && playing, root);

  // The tab asked for by its button gives the focus to the button that puts it away, and back.
  useLayoutEffect(() => {
    if (askedBy.current !== "button") return;
    askedBy.current = null;
    // The window is where it was: the focus does not scroll it.
    (tab ? hideTab : showTab).current?.focus({ preventScroll: true });
  }, [tab]);
  const ask = (shown: boolean, by: "button" | "swipe"): void => {
    askedBy.current = by;
    setTab(shown);
  };

  // Where the focus is, outside of React: a control that goes unseen or goes away takes it with it.
  const onHandle = useRef(false);
  const onAway = useRef(false);
  const onNotes = useRef(false);
  const onStay = useRef(false);
  const focused = useRef<Control | null>(null);
  useEffect(() => {
    const seen = (e: FocusEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      onHandle.current = target?.closest(".op-ribbon-handle, .play-map-end") != null;
      onAway.current = target?.closest(".play-away") != null;
      onNotes.current = target?.closest('[data-part="import-notes"]') != null;
      onStay.current = target?.closest('[data-part="stay"]') != null;
      focused.current = target !== null && root.current?.contains(target) === true ? controlOf(target) : null;
    };
    // A control let go of where it is (a tap on the paper) is let go of; one taken away by being drawn again elsewhere is not.
    const left = (e: FocusEvent): void => {
      const target = e.target instanceof Element ? e.target : null;
      if (e.relatedTarget !== null) return;
      window.setTimeout(() => {
        if (target?.isConnected === true && target.checkVisibility() && document.activeElement === document.body) {
          focused.current = null;
          onNotes.current = false;
          onStay.current = false;
        }
      });
    };
    document.addEventListener("focusin", seen);
    document.addEventListener("focusout", left);
    return () => {
      document.removeEventListener("focusin", seen);
      document.removeEventListener("focusout", left);
    };
  }, [root]);
  // A turn of the phone, or a window that grows or shrinks past a class, draws the screen in another order: the control that had the focus keeps it. The tab
  // on a phone on its side comes for a control of its own that had the focus, as it comes when it is asked for.
  useLayoutEffect(() => {
    const was = focused.current;
    const box = root.current;
    // Lost: taken out of the page, or about to be by being put out of sight.
    const active = document.activeElement;
    const lost = active === null || active === document.body || (active instanceof HTMLElement && box?.contains(active) === true && !active.checkVisibility());
    if (was === null || box === null || !lost) return;
    const el = findControl(box, was);
    if (el === null) return;
    if (landscape && !tab && el.closest(".play-top") !== null) {
      setTab(true);
      return;
    }
    el.focus();
  }, [upright, landscape, tab, root]);
  // The ends of a loop, on the tab and on the song map, go with the loop. If one of them had the focus, it is given to the loop's own control.
  useLayoutEffect(() => {
    if (looped || !onHandle.current) return;
    onHandle.current = false;
    loopButton.current?.focus();
  }, [looped]);
  // Count-in, Time or Step and the bar are put away while it plays: the focus goes to Pause, not to nowhere.
  useLayoutEffect(() => {
    if (!playing || !onAway.current) return;
    onAway.current = false;
    root.current?.querySelector<HTMLElement>('[data-part="play"]')?.focus();
  }, [playing, root]);
  // Entering Stage or leaving it, by button or by key: the focus is on the button that reverses it.
  const was = useRef(stage);
  useLayoutEffect(() => {
    if (was.current === stage) return;
    was.current = stage;
    // The button of the row, or on a phone, where the row has none in sight, the one in More's sheet.
    [...(root.current?.querySelectorAll<HTMLElement>('[data-part="stage-toggle"]') ?? [])].find((el) => el.checkVisibility())?.focus();
  }, [stage, root]);

  const header = <Header onReport={() => setReport(true)} />;
  // On a phone the tab may be drawn at half its size to share the window; not where the text is enlarged, which cannot share it anyway and wants the tab no smaller than it was. Read again whenever the page changes height, which enlarged text does.
  const bigText = rootFont > 20;
  // On a phone the window holds the tab, the neck and the transport, at the height the window has; elsewhere it is no box of its own.
  // At least the window: where large text makes what it holds taller, it grows, and the page scrolls.
  const window_ = fit === undefined ? undefined : hand ? { minHeight: fit - bar } : undefined;

  // ---- The layout of CX-05 and CX-09: the height of the window is shared between the tab and the neck here. ----
  const k = useScale();
  const neckVM = usePlayFrame((f) => (f === null ? null : f.neck));
  const lines = usePlayFrame((f) => (f === null ? 6 : f.ribbon.lines));
  const [bodyRef, body] = useMeasure<HTMLDivElement>({ width: 1180, height: 0 });
  const info = useHeightOf(root, ".play-info", flow);
  const barHeight = useHeightOf(root, ".play-transport", flow);
  // CX-05: on a short window the tab is as tall as its bars need (the paper nothing is written on is left off), and says so here.
  const [trim, setTrim] = useState<RibbonTrim>(NO_TRIM);
  const short = fit !== undefined && window.innerHeight < SHORT;
  const shown = short ? trim : NO_TRIM;
  // A short window, with either density: the shape's name, the finger legend and the import notes wait in More, so that the info row is one line and the
  // neck keeps its room (DX-09); at 1000 px the facts, Stay on this shape and the legend alone are wider than the row. Stay stays in the row with a mouse,
  // and the track, without its caption, at its end. On touch Stay waits in More too: the facts, the track and Stay at 44 px are wider than the row. More's
  // face says how many notes wait in it.
  const touch = useDensity() === "touch";
  const folded = short;
  const stayAway = short && touch;
  const warnings = usePlay((s) => s.warningCount);
  const mapped = usePlay((s) => s.songMap !== null);
  // The map's height has in it the room over its strip for the ends of a loop, set or not, so that nothing moves.
  const mapTall = mapHeight(touch ? "touch" : "mouse", rootFont);
  const mapOver = mapRoom(touch ? "touch" : "mouse", rootFont);
  // And, while the song has bookmarks, a row for their flags over that.
  const flagged = usePlay((s) => (s.bookmarks?.length ?? 0) > 0);
  const flagTall = flagRoom(touch ? "touch" : "mouse");
  // And, for a song whose file names its parts, a row for the names right over the strip.
  const named = usePlay((s) => (s.songMap?.sections.length ?? 0) > 0);
  const nameTall = namesRoom(touch ? "touch" : "mouse", rootFont);
  // The import notes and Stay move between the info row and More as the window crosses the line: the focus goes with them. Going into More, More takes
  // it; coming back, the one in the row does, and a sheet of More that had it with the focus is closed first (it is no longer in it). A sheet open on
  // anything else stays open.
  // Both effects below run after every commit and compare with what the last one saw, instead of listing what they depend on: a render that React
  // set aside and did again (another root's work came between them) was seen to commit the new `folded` without running an effect that lists it, so
  // the crossing was never noticed and the sheet stayed open (play.spec, the notes in More's sheet as the window grows, 1 run in 10).
  const wasAway = useRef({ notes: folded, stay: stayAway });
  const afterSheet = useRef<"import-notes" | "stay" | null>(null);
  useLayoutEffect(() => {
    const was = wasAway.current;
    if (was.notes === folded && was.stay === stayAway) return;
    wasAway.current = { notes: folded, stay: stayAway };
    const box = root.current;
    const part = onNotes.current && was.notes !== folded ? "import-notes" : onStay.current && was.stay !== stayAway ? "stay" : null;
    if (box === null || part === null) return;
    const lost = document.activeElement === null || document.activeElement === document.body;
    if (part === "stay" ? stayAway : folded) {
      if (lost) box.querySelector<HTMLElement>('[data-part="more"]')?.focus();
      return;
    }
    if (moreOpen) {
      afterSheet.current = part;
      setMoreOpen(false);
      return;
    }
    if (lost) box.querySelector<HTMLElement>(`.play-info [data-part="${part}"]`)?.focus();
  });
  // The sheet has closed and given the focus back to More: what came back to the row takes it.
  useLayoutEffect(() => {
    const part = afterSheet.current;
    if (moreOpen || part === null) return;
    afterSheet.current = null;
    root.current?.querySelector<HTMLElement>(`.play-info [data-part="${part}"]`)?.focus();
  });
  // And, for a piece short enough that names its chords, a row of its bars right over the controls.
  const formBars = usePlay((s) => s.nowPlaying?.formGrid?.cells.length ?? 0);
  const formTall = formBars === 0 ? 0 : formHeight(formBars, touch ? "touch" : "mouse", rootFont, body.width);
  const share = (): { tab: number; neck: number; spare: number; map: boolean; flags: boolean; names: boolean; form: boolean } | undefined => {
    if (!flow || fit === undefined || neckVM === null) return undefined;
    const upright_ = neckVM.orientation !== "horizontal";
    const own = Math.floor(body.width / k);
    // The board 4 times as long as high at the least, the strings no more than 46 apart (J82): the height of the shape for the length it is drawn.
    const shaped = playMost(neckVM, own);
    const most = upright_ ? uprightLength() * k : shaped * k;
    const least = upright_ ? most : leastHeight(neckVM.strings, short) * k;
    // The tab is drawn at S and never smaller (CX-05): it keeps its whole height, trimmed on a short window.
    const whole = trimmedHeight(lines, shown) * k;
    const tab = { full: whole, least: whole };
    const gap = (short ? 0 : GAP) * k;
    const shared = (taken: number): ReturnType<typeof playBudget> => {
      return playBudget({ room: fit - info - barHeight - taken, tab, neck: { least, most }, gap });
    };
    // The song map and the row of chords take what the window has to spare and then height of the neck; where the parts would not fit at their least
    // with them, they are left out: neither is paid for by scrolling. The answer comes from the same numbers whether they are showing or not, so that
    // it does not flicker. The map is not on a short window.
    if (!short && mapped) {
      // The chords are left out before the names, which are buttons and which the tour points at; then the names, the flags and the map.
      const tries = [
        { flags: flagged, names: named, form: formTall > 0 },
        { flags: flagged, names: named, form: false },
        { flags: flagged, names: false, form: false },
        { flags: false, names: false, form: false },
      ];
      for (const kept of tries) {
        const tried = shared(mapTall + (kept.flags ? flagTall : 0) + (kept.names ? nameTall : 0) + (kept.form ? formTall : 0));
        if (tried.spare > -0.5) return { ...tried, map: true, ...kept };
      }
    }
    const alone = shared(formTall);
    if (formTall > 0 && alone.spare > -0.5) return { ...alone, map: false, flags: false, names: false, form: true };
    return { ...shared(0), map: false, flags: false, names: false, form: false };
  };
  const given = share();
  // Large text, or a row under 45 rem: the info row wraps its words instead of cutting them (a11y; play.css, `data-wrap`).
  const wrap = bigText || body.width < 45 * rootFont;
  if (flow) {
    return (
      <div ref={root} className="play" data-flow="" data-wrap={wrap ? "" : undefined} data-short={short ? "" : undefined} data-over={given !== undefined && given.spare < 0 ? "" : undefined} style={fit === undefined ? undefined : { minHeight: fit }}>
        <div className="play-first">
          {/* The info row (DX-09): the song's facts, the shape on the neck, Stay on this shape and the finger legend, right under the top bar. */}
          <div className="play-info">
            {/* The track picker and the import notes end the song's part of the row: one press away, in the window (DX-09); on a short window the notes are in More. */}
            <Header onReport={() => setReport(true)} short={folded} marks />
            {stayAway ? null : <LensRow compact part={folded ? "stay" : "all"} />}
          </div>
          <div ref={bodyRef} className="play-body">
            <div className="play-top">
              <RibbonRegion form="full" fixed={given !== undefined} trimmed={short} onTrim={setTrim} near />
            </div>
            <NeckRegion {...(given === undefined ? {} : { height: Math.round(given.neck) })} />
          </div>
        </div>
        {given?.map === true ? <SongMap height={mapTall} room={mapOver} flags={given.flags ? flagTall : 0} names={given.names ? nameTall : 0} /> : null}
        {given?.form === false ? null : (
          <div className="play-chords" style={given === undefined ? undefined : { height: formTall }}>
            <FormGrid />
          </div>
        )}
        <Transport
          flow
          named={given?.names === true}
          loopButton={loopButton}
          away={away}
          showTab={showTab}
          onOptions={() => setOptions(true)}
          moreOpen={moreOpen}
          onMoreOpen={setMoreOpen}
          notes={folded ? warnings : 0}
          details={
            folded ? (
              <>
                <MoreNotes onReport={() => setReport(true)} />
                <div className="play-more-lens">
                  <LensRow compact part={stayAway ? "all" : "shape"} />
                </div>
              </>
            ) : null
          }
        />
        <NeckOptions open={options} onClose={() => setOptions(false)} />
        <ReportSheet open={report} onClose={() => setReport(false)} />
        <TrackSheet />
      </div>
    );
  }
  return (
    <div
      ref={root}
      className="play"
      data-stage={stage ? "" : undefined}
      data-upright={upright ? "" : undefined}
      data-landscape={landscape ? "" : undefined}
      style={fit === undefined || under ? undefined : { minHeight: fit }}
    >
      {stage || under ? null : header}
      <div
        className="play-window"
        style={window_}
        // A swipe down over the neck brings the tab.
        onPointerDown={landscape ? (e) => void (swipe.current = { x: e.clientX, y: e.clientY }) : undefined}
        onPointerUp={
          landscape
            ? (e) => {
                const from = swipe.current;
                swipe.current = null;
                if (from === null) return;
                const down = e.clientY - from.y;
                if (down > 50 && down > Math.abs(e.clientX - from.x)) ask(true, "swipe");
              }
            : undefined
        }
      >
        {stage ? (
          <StageTop />
        ) : (
          // What a tall window has to spare goes here, to the tab first. On a desk the pattern and the import notes stand beside it. On a phone on its side the tab lies over the neck, when it is asked for.
          <div className="play-top" hidden={landscape && !tab}>
            <div className="play-top-main">
              <RibbonRegion form="full" least={under && !bigText ? 0.5 : 1} across={upright ? UPRIGHT_ACROSS : undefined} />


              {landscape ? (
                <p className="play-tab-away">
                  <Button ref={hideTab} onClick={() => ask(false, "button")}>
                    Hide the tab
                  </Button>
                </p>
              ) : null}
            </div>

          </div>
        )}
        <NeckRegion />
        <Transport loopButton={loopButton} more={under ? more : null} away={away} onShowTab={landscape && !tab ? () => ask(true, "button") : undefined} showTab={showTab} onOptions={() => setOptions(true)} />
      </div>
      {under ? (
        <>
          {header}
          <div ref={setMore} className="play-transport-more" role="group" aria-label="More of the transport" />
          <FormGrid />
          <LensRow />
        </>
      ) : null}
      {stage ? null : (
        <>
          <NeckOptions open={options} onClose={() => setOptions(false)} />
          <ReportSheet open={report} onClose={() => setReport(false)} />
          <TrackSheet />
        </>
      )}
    </div>
  );
}

/** A song pressed far down the list opens at the top of its own page. */
function FromTheTop(): null {
  useLayoutEffect(() => void window.scrollTo(0, 0), []);
  return null;
}

/**
 * Play: the tab and the neck of the piece that is open, its transport and, in
 * Stage, little else. This component reads only what changes now and then;
 * the parts that follow every frame are the ribbon, the neck and the bend
 * gauge, each of which reads the frame itself. Sound is the shell's.
 */
export function PlayScreen(): ReactNode {
  const status = usePlay((s) => s.status);
  const stage = usePlay((s) => s.stage);
  return <Announcer><FromTheTop />{status === "ready" ? <Player stage={stage} /> : <Idle status={status} />}{status === "ready" && !stage ? <Tour /> : null}{status === "ready" ? <NoSound /> : null}</Announcer>;
}
