import { useId, type ReactNode } from "react";
import { TextLink } from "../../design";
import { useCommands, useLibrary, type Door } from "../../session";
import "./start.css";

interface DoorWords {
  door: Door;
  title: string;
  /** The screen it opens. */
  goes: string;
  /** What is on it when it opens. */
  line: string;
}

/** The three doors, each to a screen that is already doing something. What the line says is what opens. */
const doors = (demoHere: boolean): readonly DoorWords[] => [
  { door: "learn", title: "Learn a scale or chord", goes: "Explore", line: "A minor pentatonic, box 1, on the neck." },
  { door: "practice", title: "Practice with a click", goes: "Practice", line: "A minor pentatonic, box 1, at 80 bpm, ready to start." },
  {
    door: "play",
    title: "Play along with a tab",
    goes: "Play",
    line: demoHere ? "Minor blues in B, paused at bar 1, at full speed." : "Add a file of your own to play along with.",
  },
];

/**
 * The start page (UX-05a): a headline, one sentence, three doors, the line about sound and one link for people who
 * already have a file. No questions, no sign-up, no tour. Each door is one command, the whole card; nothing sounds
 * until something is pressed on the screen it opens.
 */
export function StartScreen(): ReactNode {
  const { shell } = useCommands();
  const base = useId();
  const demoHere = useLibrary((s) => s.demo.here);
  return (
    <div className="start">
      <h1 tabIndex={-1} className="op-heading op-heading-56 start-title">
        Pick up the guitar
      </h1>
      <p className="start-lead">Learn the notes, drill with a click, or play along with a tab. Choose one to begin.</p>
      <div className="start-doors">
        {doors(demoHere).map(({ door, title, goes, line }) => (
          <button
            key={door}
            type="button"
            className="op-button op-command start-door"
            data-control="command"
            aria-labelledby={`${base}-${door}-name`}
            aria-describedby={`${base}-${door}-more`}
            onClick={() => void shell.openDoor(door)}
          >
            <span className="start-door-title" id={`${base}-${door}-name`}>
              {title}
            </span>
            <span id={`${base}-${door}-more`} className="start-door-more">
              <span className="start-door-goes">{`Opens ${goes}.`}</span>
              <span className="start-door-line">{line}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="start-sound">Nothing makes a sound until you press something.</p>
      <p className="start-file">
        <TextLink href="#/library">Already have a file? Add it in the Library</TextLink>
      </p>
    </div>
  );
}
