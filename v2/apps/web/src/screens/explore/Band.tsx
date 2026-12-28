import { useState, type ReactNode } from "react";
import { Button, ChoiceButton, Select, widest } from "../../design";
import { ChordDiagram, Sheet } from "../../parts";
import type { ExploreCommands, ExploreState } from "../../session";
import { heard, noNextWords, placeWords } from "./say";
import { useSay } from "./Status";
import type { Tight } from "./size";
import { designerWords, positionWords } from "./words";

/** The arrows of a stepper: its buttons are named in words, for a screen reader, and drawn as an arrow. */
const BACK = "\u2039";
const ON = "\u203a";

/**
 * Where on the neck the lens is, in the toolbar over the neck (DX-05): the position system and the stepper, or the
 * voicings of a chord, or what the chord designer made. One row of controls at the toolbar's height, so that the neck
 * under it stays where it is (DX-06).
 */
export function Band({ state, commands, tight }: { state: ExploreState; commands: ExploreCommands; tight: Tight }): ReactNode {
  // The chart has its own boxes for the shapes of a chord, and no position to step through.
  if (state.type === "chord" && state.chordView === "chart") return null;
  return state.type === "chord" ? <Voicings state={state} commands={commands} tight={tight} /> : <Positions state={state} commands={commands} tight={tight} />;
}

/**
 * "Box 1" and "1 of 5", the words between the arrows of a stepper. With `all`, every name the arrows lead to, it is as
 * wide as the longest, so that the arrow after it stays under the pointer.
 */
function Place({ label, count, all = [] }: { label: string; count?: string | null | undefined; all?: readonly string[] }): ReactNode {
  return (
    <p className="explore-stepper-place" data-widest={widest(all.map((name) => `${name} ${String(all.length)} of ${String(all.length)}`))}>
      <strong>{label}</strong>
      {count === null || count === undefined ? null : <span>{count}</span>}
    </p>
  );
}

function Positions({ state, commands, tight }: { state: ExploreState; commands: ExploreCommands; tight: Tight }): ReactNode {
  const { position } = state;
  const words = positionWords(position);
  const say = useSay();
  /** Where the stepper is after the press: its name, then which of how many, and not the whole strip. */
  const step = (by: -1 | 1): void => {
    commands.stepPosition(by);
    say((s) => {
      if (s.position.count < 2) return heard("");
      const place = placeWords(s.position.current?.label ?? "Position", s.position.index, s.position.count);
      return s.nextPosition?.none === true ? { text: `${place}. ${noNextWords(s.nextPosition.word)}`, seen: true } : heard(place);
    });
  };
  return (
    <div className="explore-positions" role="group" aria-label="Position" data-snug={tight.snug ? "" : undefined} data-listed={tight.listSystems ? "" : undefined}>
      {position.systems.length < 2 ? null : <Select label="Positions" list={tight.listSystems} options={position.systems} value={position.system} onChange={commands.setPositionSystem} />}
      {words.kind === "many" ? (
        <div className="explore-stepper">
          <Button onClick={() => step(-1)} aria-label="Previous position">
            {BACK}
          </Button>
          <Place label={words.label} count={words.count} all={position.labels} />
          <Button onClick={() => step(1)} aria-label="Next position">
            {ON}
          </Button>
        </div>
      ) : words.kind === "whole" && position.systems.length > 1 ? null : (
        // The list already says "Whole neck" where there is a list.
        <Place label={words.label} />
      )}
      {state.nextPosition === null ? null : <ShowNext next={state.nextPosition} commands={commands} short={tight.shortNext} />}
      {words.kind === "none" ? <Button onClick={() => commands.setPositionSystem("whole")}>Show the whole neck</Button> : null}
    </div>
  );
}

/** The switch for the next box, shape or position, after the stepper. */
function ShowNext({ next, commands, short }: { next: NonNullable<ExploreState["nextPosition"]>; commands: ExploreCommands; short: boolean }): ReactNode {
  const say = useSay();
  return (
    <ChoiceButton
      pressed={next.on}
      // Where the toolbar has little room it shows the short words only; the name stays whole.
      aria-label={`Show the next ${next.word}`}
      onClick={() => {
        const on = !next.on;
        commands.setShowNext(on);
        say((s) => (s.nextPosition?.none === true ? { text: noNextWords(s.nextPosition.word), seen: true } : heard(on ? `Next ${next.word} shown` : `Next ${next.word} hidden`)));
      }}
    >
      {short ? `Next ${next.word}` : `Show the next ${next.word}`}
    </ChoiceButton>
  );
}

/** Which note the shapes on offer have lowest: side by side, or a list where the toolbar has no room. */
function LowestNote({ state, commands, tight }: { state: ExploreState; commands: ExploreCommands; tight: Tight }): ReactNode {
  const say = useSay();
  const { lowestNote } = state;
  if (lowestNote === null) return null;
  return (
    <div className="explore-lowest" data-terse={tight.terseLowest ? "" : undefined}>
      <Select
        label="Lowest note"
        list={tight.listLowest}
        // With no caption over it, the list says what it chooses.
        options={tight.terseLowest ? lowestNote.options.map((o) => ({ value: o.value, label: `${o.label} lowest` })) : lowestNote.options}
        value={lowestNote.value}
        onChange={(value) => {
          commands.setLowestNote(value);
          say((s) => {
            const now = s.voicings[s.voicingIndex];
            return heard(now === undefined ? "No playable shape" : placeWords(now.name, now.index, now.count));
          });
        }}
      />
    </div>
  );
}

function Voicings({ state, commands, tight }: { state: ExploreState; commands: ExploreCommands; tight: Tight }): ReactNode {
  const { designer, voicings, voicingIndex, lowestNote } = state;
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
    // A choice with no shapes stays where it can be changed.
    const other = lowestNote !== null && lowestNote.value !== "1";
    return (
      <div className="explore-voicings" role="group" aria-label="Voicings">
        <p className="explore-empty">
          <strong>No playable shape</strong>
          {other ? " with that note lowest." : " for this chord. Try another root or type."}
        </p>
        {other ? <LowestNote state={state} commands={commands} tight={tight} /> : null}
      </div>
    );
  }
  // The list has two ends here, even though the session would go round: a button that does nothing looks it.
  const atStart = voicingIndex <= 0;
  const atEnd = voicingIndex >= voicings.length - 1;
  const shapes = (from: number, count: number, label: string): ReactNode => (
    // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
    <ul className="explore-shapes" role="list" aria-label={label}>
      {voicings.slice(from, from + count).map((v, i) => (
        // eslint-disable-next-line jsx-a11y/no-redundant-roles -- a list drawn without bullets loses its role in Safari (a11y gate finding 8)
        <li key={v.index} role="listitem">
          <button type="button" className="explore-chart-box" aria-pressed={from + i === voicingIndex} onClick={() => commands.pickVoicing(from + i)}>
            <ChordDiagram vm={v} bare nameBeside />
          </button>
        </li>
      ))}
    </ul>
  );
  // The answer is on the neck, which shows the shape; here are its name, "1 of 6", the way through them and to all of them (DX-05, DX-06).
  return (
    <div className="explore-voicings" role="group" aria-label="Voicings">
      <div className="explore-stepper">
        <Button aria-label="Previous voicing" aria-disabled={atStart ? true : undefined} onClick={() => !atStart && step(-1)}>
          {BACK}
        </Button>
        <Place label={voicing.name} count={`${voicing.index} of ${voicing.count}`} all={voicings.map((v) => v.name)} />
        <Button aria-label="Next voicing" aria-disabled={atEnd ? true : undefined} onClick={() => !atEnd && step(1)}>
          {ON}
        </Button>
      </div>
      {voicing.count < 2 ? null : (
        <Button aria-haspopup="dialog" aria-label={`See all ${String(voicing.count)} shapes`} onClick={() => setAll(true)}>
          {tight.shortSeeAll ? `See all ${String(voicing.count)}` : `See all ${String(voicing.count)} shapes`}
        </Button>
      )}
      <LowestNote state={state} commands={commands} tight={tight} />
      <Sheet open={all} onClose={() => setAll(false)} title={`All ${String(voicing.count)} shapes`}>
        {lowestNote?.groups == null
          ? shapes(0, voicings.length, "All shapes")
          : lowestNote.groups.map((g) => (
              <section key={g.label} className="explore-shape-group">
                <h3>{g.label}</h3>
                {shapes(g.from, g.count, `${g.label} shapes`)}
              </section>
            ))}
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
