import { useState, type ReactNode } from "react";
import { Button, Select } from "../../design";
import { ChordDiagram, Sheet } from "../../parts";
import type { ExploreCommands, ExploreState } from "../../session";
import { heard, placeWords } from "./say";
import { useSay } from "./Status";
import { designerWords, positionWords } from "./words";

/** The arrows of a stepper: its buttons are named in words, for a screen reader, and drawn as an arrow. */
const BACK = "\u2039";
const ON = "\u203a";

/**
 * Where on the neck the lens is, in the toolbar over the neck (DX-05): the position system and the stepper, or the
 * voicings of a chord, or what the chord designer made. One row of controls at the toolbar's height, so that the neck
 * under it stays where it is (DX-06).
 */
export function Band({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  // The chart has its own boxes for the shapes of a chord, and no position to step through.
  if (state.type === "chord" && state.chordView === "chart") return null;
  return state.type === "chord" ? <Voicings state={state} commands={commands} /> : <Positions state={state} commands={commands} />;
}

/** "Box 1" and "1 of 5", the words between the arrows of a stepper. */
function Place({ label, count }: { label: string; count?: string | null | undefined }): ReactNode {
  return (
    <p className="explore-stepper-place">
      <strong>{label}</strong>
      {count === null || count === undefined ? null : <span>{count}</span>}
    </p>
  );
}

function Positions({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { position } = state;
  const words = positionWords(position);
  const say = useSay();
  /** Where the stepper is after the press: its name, then which of how many, and not the whole strip. */
  const step = (by: -1 | 1): void => {
    commands.stepPosition(by);
    say((s) => heard(s.position.count < 2 ? "" : placeWords(s.position.current?.label ?? "Position", s.position.index, s.position.count)));
  };
  return (
    <div className="explore-positions" role="group" aria-label="Position">
      {position.systems.length < 2 ? null : <Select label="Positions" options={position.systems} value={position.system} onChange={commands.setPositionSystem} />}
      {words.kind === "many" ? (
        <div className="explore-stepper">
          <Button onClick={() => step(-1)} aria-label="Previous position">
            {BACK}
          </Button>
          <Place label={words.label} count={words.count} />
          <Button onClick={() => step(1)} aria-label="Next position">
            {ON}
          </Button>
        </div>
      ) : words.kind === "whole" && position.systems.length > 1 ? null : (
        // The list already says "Whole neck" where there is a list.
        <Place label={words.label} />
      )}
      {words.kind === "none" ? <Button onClick={() => commands.setPositionSystem("whole")}>Show the whole neck</Button> : null}
    </div>
  );
}

function Voicings({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { designer, voicings, voicingIndex } = state;
  const say = useSay();
  const [all, setAll] = useState(false);
  const step = (by: -1 | 1): void => {
    commands.stepVoicing(by);
    say((s) => {
      const now = s.voicings[s.voicingIndex];
      return heard(now === undefined ? "" : placeWords(now.name, now.index, now.count));
    });
  };
  if (designer.active) return <Designer state={state} commands={commands} />;
  const voicing = voicings[voicingIndex];
  if (voicing === undefined) {
    return (
      <div className="explore-voicings" role="group" aria-label="Voicings">
        <p className="explore-empty">
          <strong>No playable shape</strong> for this chord. Try another root or type.
        </p>
      </div>
    );
  }
  // The list has two ends here, even though the session would go round: a button that does nothing looks it.
  const atStart = voicingIndex <= 0;
  const atEnd = voicingIndex >= voicings.length - 1;
  const quality = state.choice.type === "chord" ? state.choice.quality : null;
  const shapeAt = (i: number): void => {
    if (quality !== null) commands.showVoicing(quality, i);
  };
  // The answer is on the neck, which shows the shape; here are its name, "1 of 6", the way through them and to all of them (DX-05, DX-06).
  return (
    <div className="explore-voicings" role="group" aria-label="Voicings">
      <div className="explore-stepper">
        <Button aria-label="Previous voicing" aria-disabled={atStart ? true : undefined} onClick={() => !atStart && step(-1)}>
          {BACK}
        </Button>
        <Place label={voicing.name} count={`${voicing.index} of ${voicing.count}`} />
        <Button aria-label="Next voicing" aria-disabled={atEnd ? true : undefined} onClick={() => !atEnd && step(1)}>
          {ON}
        </Button>
      </div>
      {voicing.count < 2 ? null : (
        <Button aria-haspopup="dialog" onClick={() => setAll(true)}>
          {`See all ${String(voicing.count)} shapes`}
        </Button>
      )}
      <Sheet open={all} onClose={() => setAll(false)} title={`All ${String(voicing.count)} shapes`}>
        {/* eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8) */}
        <ul className="explore-shapes" role="list" aria-label="All shapes">
          {voicings.map((v, i) => (
            // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
            <li key={v.index} role="listitem">
              <button type="button" className="explore-chart-box" aria-pressed={i === voicingIndex} onClick={() => shapeAt(i)}>
                <ChordDiagram vm={v} bare nameBeside />
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}

/** Tap notes on the neck, read what chord they make: the name in the toolbar, the notes on the neck. */
function Designer({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { designer } = state;
  const words = designerWords(designer);
  return (
    <div className="explore-designer" role="group" aria-label="Chord designer">
      <div className="explore-designer-says">
        <h3 className="explore-designer-name">{words.headline}</h3>
        {words.detail === null ? null : <p>{words.detail}</p>}
      </div>
      {designer.notes.length === 0 ? null : <Button onClick={commands.clearDesigner}>Clear notes</Button>}
    </div>
  );
}
