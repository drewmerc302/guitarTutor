import type { ReactNode } from "react";
import { Button, ChoiceButton, Go, Heading, LinkButton, TextField } from "../../design";
import type { ExploreCommands, ExploreState } from "../../session";
import { degreesNow } from "./say";
import { StatusRegion, useSay } from "./Status";

interface DetailProps {
  state: ExploreState;
  commands: ExploreCommands;
  /** A link the browser would not copy, for the player to copy by hand. */
  link: string | null;
  onCopy(): void;
}

/** The lens in words: what it is made of, what it sounds like, what fits it; and what can be done with it. */
export function DetailStrip({ state, commands, link, onCopy }: DetailProps): ReactNode {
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
    <section className="explore-detail" aria-labelledby="explore-lens-title">
      <Heading level={2} size={24}>
        <span id="explore-lens-title">{state.title}</span>
      </Heading>
      <dl className="explore-facts">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="explore-actions">
        <Go onClick={commands.auditionLens}>Hear it</Go>
        {state.type === "intervals" ? null : <Button onClick={commands.sendToPractice}>Practice this</Button>}
        <Button
          onClick={() => {
            commands.saveLens();
          }}
        >
          Save this view
        </Button>
        <Button onClick={onCopy}>Copy link</Button>
      </div>
      <StatusRegion />
      {link === null ? null : <TextField label="Link" value={link} onChange={() => undefined} readOnly onFocus={(e) => e.currentTarget.select()} />}
    </section>
  );
}

/** The formula is the switch: each degree is one 44 pixel toggle, off when hidden, with a way back to all. */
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
      <Button aria-disabled={hiddenDegrees.length === 0 ? true : undefined} onClick={() => {
          if (hiddenDegrees.length === 0) return;
          commands.showAllDegrees();
          say(degreesNow);
        }}>
        Show every degree
      </Button>
    </div>
  );
}
