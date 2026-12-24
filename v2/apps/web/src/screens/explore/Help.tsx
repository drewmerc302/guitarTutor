import { useState, type ReactNode } from "react";
import { Button, Heading } from "../../design";
import { Sheet } from "../../parts";
import { LABEL_LINES, WORDS, type ExploreState } from "../../session";
import { KeySwatch } from "./ExploreNeck";
import { dotLine, lensLine } from "./helpLines";
import { keyItems } from "./words";
import "./help.css";

const LABELS = [
  ["Degrees", LABEL_LINES.degree],
  ["Notes", LABEL_LINES.note],
  ["Fingers", LABEL_LINES.finger],
] as const;

const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);

/** "What am I looking at", beside the key to the markers: the lens, the dots on view, the labels and the words, in a side sheet. */
export function Help({ state }: { state: ExploreState }): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button data-help="" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span aria-hidden="true">?</span> What am I looking at
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="What you're looking at">
        {open ? <Body state={state} /> : null}
      </Sheet>
    </>
  );
}

function Body({ state }: { state: ExploreState }): ReactNode {
  const items = keyItems(state);
  return (
    <div className="explore-help">
      <Heading level={3} size={24}>
        On the neck now
      </Heading>
      <p className="explore-help-title">{state.title}</p>
      <p>{lensLine(state)}</p>
      {items.length === 0 ? null : (
        <>
          <Heading level={3} size={24}>
            The dots
          </Heading>
          <dl className="explore-help-dots">
            {items.map((item) => (
              <div key={item.id} data-dot={item.id}>
                <KeySwatch item={item} />
                {/* The key's words for the finger numbers are the numbers themselves, which the line says. */}
                <dt>{item.id === "fingers" ? "Finger numbers" : item.label}</dt>
                <dd>{dotLine(item.id, state.type)}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <Heading level={3} size={24}>
        The labels
      </Heading>
      <dl>
        {LABELS.map(([name, line]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{line}</dd>
          </div>
        ))}
      </dl>
      <Heading level={3} size={24}>
        Words
      </Heading>
      <dl>
        {WORDS.map(({ word, line }) => (
          <div key={word}>
            <dt>{capital(word)}</dt>
            <dd>{line}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
