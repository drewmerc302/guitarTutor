import type { ReactNode } from "react";
import { Button, Heading, TextField } from "../../design";
import type { ExploreCommands, ExploreState } from "../../session";

interface DetailProps {
  state: ExploreState;
  commands: ExploreCommands;
  /** Said under the actions after one was done: "Saved", "Link copied". */
  status: string;
  /** A link the browser would not copy, for the player to copy by hand. */
  link: string | null;
  onSave(): void;
  onCopy(): void;
}

/** The lens in words: what it is made of, what it sounds like, what fits it; and what can be done with it. */
export function DetailStrip({ state, commands, status, link, onSave, onCopy }: DetailProps): ReactNode {
  const { detail, parentScale } = state;
  const facts: [string, string][] = [
    ["Formula", detail.degrees.join(" ")],
    ["Notes", detail.notes.join(" ")],
    ...(detail.mood === null ? [] : ([["Mood", detail.mood]] as [string, string][])),
    ...(parentScale === null ? [] : ([["Parent scale", parentScale]] as [string, string][])),
    ...(detail.fitsChords.length === 0 ? [] : ([["Chords it fits", detail.fitsChords.join(", ")]] as [string, string][])),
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
        <Button kind="solid" onClick={commands.auditionLens}>
          Hear it
        </Button>
        {state.type === "intervals" ? null : <Button onClick={commands.sendToPractice}>Practise this</Button>}
        <Button onClick={onSave}>Save lens</Button>
        <Button onClick={onCopy}>Copy link</Button>
      </div>
      <p role="status" className="explore-status">
        {state.message ?? status}
      </p>
      {link === null ? null : <TextField label="Link" value={link} onChange={() => undefined} readOnly onFocus={(e) => e.currentTarget.select()} />}
    </section>
  );
}
