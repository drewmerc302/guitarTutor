import { useState, type MouseEvent, type ReactNode } from "react";
import { Button, Choice, ChoiceButton, FieldButton, Go, LinkButton, TextField } from "../../design";
import { Sheet } from "../../parts";
import type { ExploreCommands, ExploreState } from "../../session";
import { Band } from "./Band";
import { MarkerKey } from "./ExploreNeck";
import { OverlayControls, OverlaySheet } from "./Overlay";
import { degreesNow, heard, rangeWords } from "./say";
import { PAGE_FRETS, PAGES, WHOLE_FRETS, type Page } from "./size";
import { StatusRegion, useSay } from "./Status";

interface ToolbarProps {
  state: ExploreState;
  commands: ExploreCommands;
  onCopy(): void;
  /** The quieter actions (Practice this, Save this view, Copy link, the overlay) are in More: on touch with a narrow main column (DX-05). */
  folded: boolean;
  /** The page of 12 frets in view, where the frame shows 12 and not the whole neck (DX-06); `null` for the whole neck. */
  page: Page | null;
  onPage(page: Page): void;
}

/** Hear it, which reads Stop while the lens sounds (spec 04 section 3.2): as wide as its longer words, so that nothing beside it moves. */
function HearIt({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const [now, other] = state.hearing ? ["Stop", "Hear it"] : ["Hear it", "Stop"];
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
 * The toolbar over the neck (DX-05): the lens in words, Hear it, Practice this, Save this view, Copy link, where on the
 * neck the lens is and the overlay, and the pager where the neck is shown in two pages. Its rows have a height the window's
 * width sets (the screen reserves it), so that the neck under it never moves when the lens changes (DX-06).
 */
export function Toolbar({ state, commands, onCopy, folded, page, onPage }: ToolbarProps): ReactNode {
  const [more, setMore] = useState(false);
  const [overlay, setOverlay] = useState(false);
  const charted = state.type === "chord" && state.chordView === "chart";
  const actions = (
    <>
      {state.type === "intervals" ? null : <Button onClick={commands.sendToPractice}>Practice this</Button>}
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
  // In More, a press closes it; the overlay's sheet opens after it, from here, as More's content is gone by then.
  const fromMore = (e: MouseEvent): void => {
    const pressed = e.target instanceof Element ? e.target.closest("button") : null;
    if (pressed === null) return;
    setMore(false);
    if (pressed.hasAttribute("data-overlay-open")) setOverlay(true);
  };
  return (
    <section className="explore-toolbar explore-result" aria-labelledby="explore-lens-title">
      <div className="explore-toolbar-group">
        <h2 className="explore-title" id="explore-lens-title" title={state.title}>
          {state.title}
        </h2>
        <div className="explore-actions">
          <HearIt state={state} commands={commands} />
          {folded ? (
            <>
              <FieldButton value="More" aria-haspopup="dialog" aria-label="More: Practice this, Save this view, Copy link, overlay" data-part="more" onClick={() => setMore(true)} />
              <Sheet open={more} onClose={() => setMore(false)} title="More" from="bottom">
                {/* The presses come up from the buttons inside; the box itself takes none. */}
                {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
                <div className="explore-more" onClick={fromMore}>
                  {actions}
                  {charted ? null : <OverlayControls state={state} commands={commands} open={false} onOpen={() => undefined} sheet={false} />}
                </div>
              </Sheet>
              {charted ? null : <OverlaySheet state={state} commands={commands} open={overlay} onClose={() => setOverlay(false)} />}
            </>
          ) : (
            actions
          )}
        </div>
      </div>
      <div className="explore-toolbar-group">
        <Band state={state} commands={commands} />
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
export function InfoRow({ state, commands, link }: { state: ExploreState; commands: ExploreCommands; link: string | null }): ReactNode {
  const { detail, parentScale } = state;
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
  const facts: [string, ReactNode][] = [
    ["Formula", state.type === "intervals" ? detail.degrees.join(" ") : <Degrees state={state} commands={commands} />],
    ["Notes", detail.notes.join(" ")],
    ...(detail.mood === null ? [] : ([["Mood", detail.mood]] as [string, string][])),
    ...(parentScale === null ? [] : ([["Parent scale", parentScale]] as [string, string][])),
    ...(detail.fitsChords.length === 0 ? [] : ([["Chords it fits", fits]] as [string, ReactNode][])),
  ];
  return (
    <div className="explore-info explore-under">
      <MarkerKey state={state} />
      <dl className="explore-facts">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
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
