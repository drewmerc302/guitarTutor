import type { ReactNode } from "react";
import { Button, Disclosure, Heading, Select } from "../../design";
import { ChordDiagram } from "../../parts";
import type { ExploreCommands, ExploreState } from "../../session";
import { heard, placeWords } from "./say";
import { useSay } from "./Status";
import { designerWords, positionWords } from "./words";

/** Where on the neck the lens is: the position system and the stepper, or the voicings of a chord. */
export function Band({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  // The chart has its own boxes for the shapes of a chord, and no position to step through.
  if (state.type === "chord" && state.chordView === "chart") return null;
  return state.type === "chord" ? <Voicings state={state} commands={commands} /> : <Positions state={state} commands={commands} />;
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
    <section className="explore-positions" aria-label="Position">
      {position.systems.length < 2 ? null : (
        <Select label="Positions" options={position.systems} value={position.system} onChange={commands.setPositionSystem} />
      )}
      {words.kind === "many" ? (
        <div className="explore-stepper">
          <Button onClick={() => step(-1)} aria-label="Previous position">
            Previous
          </Button>
          <p className="explore-stepper-place">
            <strong>{words.label}</strong> <span>{words.count}</span>
          </p>
          <Button onClick={() => step(1)} aria-label="Next position">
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
  const say = useSay();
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
  const quality = state.choice.type === "chord" ? state.choice.quality : null;
  const shapeAt = (i: number): void => {
    if (quality !== null) commands.showVoicing(quality, i);
  };
  // The answer is the biggest thing here (UX-09a): the chord's name in wood type, one box about 180 px tall, "1 of 6", and the way to the others.
  return (
    <section className="explore-voicings explore-answer" aria-label="Voicings">
      <Heading level={3} size={56}>
        {voicing.name}
      </Heading>
      <div className="explore-carousel">
        <div className="explore-diagram explore-answer-box">
          <ChordDiagram vm={voicing} bare nameBeside />
          {/* The diagram's words carry the place ("Shape, 1 of 6: ..."); the line is for the eye. */}
          <p className="explore-stepper-place" aria-hidden="true">
            <span>{`${voicing.index} of ${voicing.count}`}</span>
          </p>
        </div>
        <div className="explore-carousel-buttons">
          <Button aria-label="Previous voicing" aria-disabled={atStart ? true : undefined} onClick={() => !atStart && step(-1)}>
            Previous
          </Button>
          <Button aria-label="Next voicing" aria-disabled={atEnd ? true : undefined} onClick={() => !atEnd && step(1)}>
            Next
          </Button>
        </div>
      </div>
      {voicing.count < 2 ? null : (
        <Disclosure summary={`See all ${String(voicing.count)} shapes`}>
          <ul className="explore-shapes" aria-label="All shapes">
            {voicings.map((v, i) => (
              <li key={v.index}>
                <button type="button" className="explore-chart-box" aria-pressed={i === voicingIndex} onClick={() => shapeAt(i)}>
                  <ChordDiagram vm={v} bare nameBeside />
                </button>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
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
