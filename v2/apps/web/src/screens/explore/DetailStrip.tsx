import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from "react";
import { Button, Choice, ChoiceButton, FieldButton, Go, LinkButton, TextField, widest } from "../../design";
import { Sheet } from "../../parts";
import type { ExploreCommands, ExploreState } from "../../session";
import { Band } from "./Band";
import { FingerKey } from "../practice/NeckKey";
import { MarkerKey } from "./ExploreNeck";
import { Help, HelpButton, HelpSheet } from "./Help";
import { OverlayControls, OverlaySheet } from "./Overlay";
import { degreesNow, heard, rangeWords } from "./say";
import { PAGE_FRETS, PAGES, WHOLE_FRETS, type Page, type Tight } from "./size";
import { StatusRegion, useSay } from "./Status";

interface ToolbarProps {
  state: ExploreState;
  commands: ExploreCommands;
  onCopy(): void;
  /** The quieter actions (Save this view, Copy link, the overlay, the help) are in More: on touch with a narrow main column (DX-05). */
  folded: boolean;
  /** What the position group does without where the toolbar has little room. */
  tight: Tight;
  /** The page of 12 frets in view, where the frame shows 12 and not the whole neck (DX-06); `null` for the whole neck. */
  page: Page | null;
  onPage(page: Page): void;
}

/** Hear it, which reads Stop while the lens sounds (spec 04 section 3.2): as wide as its longer words, so that nothing beside it moves. */
function HearIt({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const [now, other] = state.hearing ? ["Stop", "Hear it"] : ["Hear it", "Stop"];
  // A change of the button's name is not said where the focus stays on it: the status region says it (a11y gate finding 2), the end of a run on its own too.
  const say = useSay();
  const was = useRef(state.hearing);
  useEffect(() => {
    if (was.current === state.hearing) return;
    was.current = state.hearing;
    say(state.hearing ? (s) => heard(`Playing ${s.title}`) : () => heard("Stopped"));
  }, [state.hearing, say]);
  return (
    <Go glyph={state.hearing ? "stop" : "play"} data-hear="" aria-label={now} onClick={state.hearing ? commands.stopLens : commands.auditionLens}>
      <span className="explore-go-words">
        <span>{now}</span>
        <span className="explore-go-other" aria-hidden="true">
          {other}
        </span>
      </span>
    </Go>
  );
}

/** "Frets 0 to 12 | 12 to 24": the two pages of a neck that does not fit whole, in place of Lower and Higher frets (DX-06). */
function Pager({ page, onPage }: { page: Page; onPage(page: Page): void }): ReactNode {
  const say = useSay();
  return (
    <div className="explore-pager">
      <Choice<Page>
        legend="Frets"
        options={PAGES.map((p) => ({ value: p, label: `${String(p)} to ${String(p + 12)}` }))}
        value={page}
        onChange={(p) => {
          onPage(p);
          // The frets of the page, as the old Lower and Higher frets said them: the words of this press, which a later move does not change.
          say(() => heard(rangeWords(p, p + PAGE_FRETS, WHOLE_FRETS)));
        }}
      />
    </div>
  );
}

/**
 * The toolbar over the neck (DX-05): the lens in words, Hear it (a set of intervals only: Start plays the others), Save this view, Copy link, where on the
 * neck the lens is and the overlay, and the pager where the neck is shown in two pages. Its rows have a height the window's
 * width sets (the screen reserves it), so that the neck under it never moves when the lens changes (DX-06).
 */
export function Toolbar({ state, commands, onCopy, folded, tight, page, onPage }: ToolbarProps): ReactNode {
  const [more, setMore] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const [help, setHelp] = useState(false);
  const charted = state.type === "chord" && state.chordView === "chart";
  const actions = (
    <>
      <Button
        onClick={() => {
          commands.saveLens();
        }}
      >
        Save this view
      </Button>
      <Button onClick={onCopy}>Copy link</Button>
    </>
  );
  const overlayControls = charted ? null : <OverlayControls state={state} commands={commands} open={overlay} onOpen={setOverlay} />;
  // In More, a press closes it; the overlay's sheet and the help open after it, from here, as More's content is gone by then.
  const fromMore = (e: MouseEvent): void => {
    const pressed = e.target instanceof Element ? e.target.closest("button") : null;
    if (pressed === null) return;
    setMore(false);
    if (pressed.hasAttribute("data-overlay-open")) setOverlay(true);
    if (pressed.hasAttribute("data-help")) setHelp(true);
  };
  // A control that goes away with the focus on it (the actions folding into More, the pager going) hands the focus on, to
  // More or else the lens's heading, and not to the page (a11y gate finding 5). Only the toolbar's own controls: a sheet
  // gives the focus back itself.
  const box = useRef<HTMLElement>(null);
  const focused = useRef<Element | null>(null);
  const onFocus = (e: FocusEvent<HTMLElement>): void => {
    focused.current = e.currentTarget.contains(e.target) ? e.target : null;
  };
  useLayoutEffect(() => {
    const gone = focused.current;
    if (gone === null || gone.isConnected) return;
    focused.current = null;
    const now = document.activeElement;
    if (now !== null && now !== document.body) return;
    const to = box.current?.querySelector<HTMLElement>('[data-part="more"]') ?? box.current?.querySelector<HTMLElement>("#explore-lens-title");
    to?.focus();
  });
  return (
    <section ref={box} className="explore-toolbar explore-result" aria-labelledby="explore-lens-title" onFocus={onFocus}>
      <div className="explore-toolbar-group">
        <h2 className="explore-title" id="explore-lens-title" title={state.title} tabIndex={-1} data-widest={widest(state.titles)}>
          {state.title}
        </h2>
        <div className="explore-actions">
          {state.type === "intervals" ? <HearIt state={state} commands={commands} /> : null}
          {folded ? (
            <>
              <FieldButton value="More" aria-haspopup="dialog" aria-label="More actions" data-part="more" onClick={() => setMore(true)} />
              <Sheet open={more} onClose={() => setMore(false)} title="More" from="bottom">
                {/* The presses come up from the buttons inside; the box itself takes none. */}
                {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
                <div className="explore-more" onClick={fromMore}>
                  {actions}
                  {charted ? null : <OverlayControls state={state} commands={commands} open={false} onOpen={() => undefined} sheet={false} />}
                  <HelpButton />
                </div>
              </Sheet>
              {charted ? null : <OverlaySheet state={state} commands={commands} open={overlay} onClose={() => setOverlay(false)} />}
              <HelpSheet state={state} open={help} onClose={() => setHelp(false)} />
            </>
          ) : (
            actions
          )}
        </div>
      </div>
      <div className="explore-toolbar-group">
        <Band state={state} commands={commands} tight={tight} />
        {folded ? null : overlayControls}
      </div>
      {page === null || charted ? null : <Pager page={page} onPage={onPage} />}
    </section>
  );
}

/**
 * The info row under the neck (DX-05): the key to the markers, the formula (each degree a switch), the notes, the mood,
 * the parent scale and the chords it fits; the link to copy by hand, and the one status region of the screen.
 */
export function InfoRow({ state, commands, link, short, folded }: { state: ExploreState; commands: ExploreCommands; link: string | null; short: boolean; folded: boolean }): ReactNode {
  const { detail, parentScale } = state;
  // A row with more in it than it shows is a region a keyboard can reach and scroll, named for the lens (a11y gate finding 3).
  const box = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (el === null) return undefined;
    const measure = (): void => setOver(el.scrollHeight > el.clientHeight + 1);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    for (const child of el.children) watch.observe(child);
    return () => watch.disconnect();
  });
  const fits = (
    <>
      {detail.fitsChords.map((name, i) => (
        <span key={name}>
          {i === 0 ? null : ", "}
          <LinkButton onClick={() => void commands.showChord(name)}>{name}</LinkButton>
        </span>
      ))}
    </>
  );
  const chords: [string, ReactNode][] = detail.fitsChords.length === 0 ? [] : [["Chords it fits", fits]];
  const words: [string, ReactNode][] = [...(detail.mood === null ? [] : ([["Mood", detail.mood]] as [string, string][])), ...(parentScale === null ? [] : ([["Parent scale", parentScale]] as [string, string][]))];
  const lens: [string, ReactNode][] = [
    ["Formula", state.type === "intervals" ? detail.degrees.join(" ") : <Degrees state={state} commands={commands} />],
    ["Notes", detail.notes.join(" ")],
  ];
  // On a short window the chord links, which do something, come first, beside the key, and the words after, where the row may have to be scrolled to them (tc gate finding 1).
  const facts = short ? [...chords, ...lens, ...words] : [...lens, ...words, ...chords];
  const named = `${state.type.charAt(0).toUpperCase()}${state.type.slice(1)} facts`;
  return (
    // While it scrolls, a keyboard reaches it with Tab to scroll it.
    <div ref={box} className="explore-info explore-under" role={over ? "region" : undefined} aria-label={over ? named : undefined} tabIndex={over ? 0 : undefined}>
      <MarkerKey state={state} />
      <FingerKey />
      {folded ? null : <Help state={state} />}
      {/* Each fact a list of one term, a box of its own that wraps in the row as the others do (a11y gate finding 8). */}
      {facts.map(([term, value]) => (
        <dl key={term} className="explore-facts">
          <dt>{term}</dt>
          <dd>{value}</dd>
        </dl>
      ))}
      {link === null ? null : <TextField label="Link" value={link} onChange={() => undefined} readOnly onFocus={(e) => e.currentTarget.select()} />}
      <StatusRegion />
    </div>
  );
}

/** The formula is the switch: each degree is a toggle of the density's size, off when hidden, with a way back to all. */
function Degrees({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { detail, hiddenDegrees } = state;
  const say = useSay();
  return (
    <div className="explore-degrees" role="group" aria-label="Degrees shown">
      {detail.degrees.map((degree, i) => (
        <ChoiceButton
          key={degree}
          pressed={!hiddenDegrees.includes(degree)}
          aria-label={`${degree}, ${detail.notes[i] ?? ""}`.replace(/, $/, "")}
          onClick={() => {
            commands.toggleDegree(degree);
            say(degreesNow);
          }}
        >
          {degree}
        </ChoiceButton>
      ))}
      <Button
        aria-disabled={hiddenDegrees.length === 0 ? true : undefined}
        onClick={() => {
          if (hiddenDegrees.length === 0) return;
          commands.showAllDegrees();
          say(degreesNow);
        }}
      >
        Show every degree
      </Button>
    </div>
  );
}
