import type { ReactNode } from "react";
import { Heading } from "../../../design";
import { useCommands, WARM_UP } from "../../../session";
import { BASICS_NAMES } from "../words";
import { showScale } from "./FirstScales";
import { Lesson } from "./Lesson";

const WRONG: readonly { what: string; why: string }[] = [
  { what: "It buzzes.", why: "Move the finger closer to the fret in front of it." },
  { what: "A string is dead.", why: "Another finger is leaning on it. Stand the finger up on its tip." },
  { what: "Fingertips hurt.", why: "Normal for the first weeks. Stop, and come back tomorrow." },
  { what: "The change is late.", why: "Slow the click until it is on time, then go up by 5." },
];

/** What to do with fifteen minutes, each part with the way to it, and what to do when it sounds wrong. */
export function HowToPractice(): ReactNode {
  const { explore } = useCommands();
  return (
    <Lesson
      name={BASICS_NAMES["how-to-practice"]}
      rail={
        <div className="basics-aside">
          <p>In all</p>
          <p className="basics-large">15 minutes</p>
          <p>A little every day beats two hours on Sunday. Tune up first: a guitar that is out of tune sounds wrong however well you play.</p>
        </div>
      }
    >
      <ol className="basics-steps">
        <Step when="First 5 minutes" what="Change chords" href={`#/practice/first-songs/${WARM_UP}`} go="Start with Em and Am">
          Two chords, back and forth, one strum each. Count the clean changes in a minute, and beat that number tomorrow.
        </Step>
        <Step when="Next 5 minutes" what="One scale, slowly" href="#/practice/first-scales" go="Start the pentatonic" onGo={() => showScale(explore, "minor-pentatonic")}>
          Up and down with the click. Slow enough that every note rings. Speed comes by itself.
        </Step>
        <Step when="Last 5 minutes" what="A song" href="#/practice/first-songs" go="Pick a first song">
          Play it through and do not stop for mistakes. Keeping time matters more than the odd wrong note.
        </Step>
      </ol>
      <section className="basics-wrong">
        <Heading level={2} size={24}>
          When it sounds wrong
        </Heading>
        <dl>
          {WRONG.map(({ what, why }) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>{why}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Lesson>
  );
}

function Step({ when, what, href, go, onGo, children }: { readonly when: string; readonly what: string; readonly href: string; readonly go: string; readonly onGo?: () => void; readonly children: string }): ReactNode {
  return (
    <li className="basics-step">
      <p className="basics-when">{when}</p>
      <h2>{what}</h2>
      <p>{children}</p>
      <a className="op-button op-command" data-control="command" href={href} onClick={onGo}>
        {go}
      </a>
    </li>
  );
}

