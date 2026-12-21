import type { ReactNode } from "react";
import { Button, Select } from "../../design";
import { ChordDiagram } from "../../parts";
import type { ExploreCommands, ExploreState } from "../../session";
import { designerWords, positionWords } from "./words";

/** Where on the neck the lens is: the position system and the stepper, or the voicings of a chord. */
export function Band({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  return state.type === "chord" ? <Voicings state={state} commands={commands} /> : <Positions state={state} commands={commands} />;
}

function Positions({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { position } = state;
  const words = positionWords(position);
  return (
    <section className="explore-positions" aria-label="Position">
      {position.systems.length < 2 ? null : (
        <Select label="Positions" options={position.systems} value={position.system} onChange={commands.setPositionSystem} />
      )}
      {words.kind === "many" ? (
        <div className="explore-stepper">
          <Button onClick={() => commands.stepPosition(-1)} aria-label="Previous position">
            Previous
          </Button>
          <p className="explore-stepper-place">
            <strong>{words.label}</strong> <span>{words.count}</span>
          </p>
          <Button onClick={() => commands.stepPosition(1)} aria-label="Next position">
            Next
          </Button>
        </div>
      ) : words.kind === "whole" && position.systems.length > 1 ? null : (
        // The list already says "Whole neck" where there is a list.
        <p className="explore-stepper-place">
          <strong>{words.label}</strong>
        </p>
      )}
      {words.kind === "none" ? <Button onClick={() => commands.setPositionSystem("whole")}>Show the whole neck</Button> : null}
    </section>
  );
}

function Voicings({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { designer, voicings, voicingIndex } = state;
  if (designer.active) return <Designer state={state} commands={commands} />;
  const voicing = voicings[voicingIndex];
  if (voicing === undefined) {
    return (
      <section className="explore-voicings" aria-label="Voicings">
        <p className="explore-empty">
          <strong>No playable shape</strong> for this chord. Try another root or type.
        </p>
      </section>
    );
  }
  // The list has two ends here, even though the session would go round: a button that does nothing looks it.
  const atStart = voicingIndex <= 0;
  const atEnd = voicingIndex >= voicings.length - 1;
  return (
    <section className="explore-voicings" aria-label="Voicings">
      <div className="explore-carousel">
        <div className="explore-diagram">
          <ChordDiagram vm={voicing} bare />
          <p className="explore-stepper-place">
            <strong>{voicing.name}</strong> <span>{`${voicing.index} of ${voicing.count}`}</span>
          </p>
        </div>
        <div className="explore-carousel-buttons">
          <Button aria-label="Previous voicing" aria-disabled={atStart ? true : undefined} onClick={() => !atStart && commands.stepVoicing(-1)}>
            Previous
          </Button>
          <Button aria-label="Next voicing" aria-disabled={atEnd ? true : undefined} onClick={() => !atEnd && commands.stepVoicing(1)}>
            Next
          </Button>
        </div>
      </div>
    </section>
  );
}

/** Tap notes on the neck, read what chord they make. */
function Designer({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { designer } = state;
  const words = designerWords(designer);
  return (
    <section className="explore-designer" aria-label="Chord designer">
      <div className="explore-diagram">{designer.diagram === null ? null : <ChordDiagram vm={designer.diagram} bare />}</div>
      <div className="explore-designer-says">
        <h3 className="explore-designer-name">{words.headline}</h3>
        {words.detail === null ? null : <p>{words.detail}</p>}
        {designer.notes.length === 0 ? null : <Button onClick={commands.clearDesigner}>Clear notes</Button>}
      </div>
    </section>
  );
}
