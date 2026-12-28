import type { ReactNode } from "react";
import { Button } from "../../design";
import { useCommands, useExplore, usePractice } from "../../session";

/** Why the drill cannot start, in words; `straight` offers the plain pattern, which fits any shape. */
function Problem({ straight }: { readonly straight: boolean }): ReactNode {
  const problem = usePractice((s) => s.drill.problem);
  const { practice } = useCommands();
  if (problem === null) return null;
  return (
    <div className="practice-problem" data-part="exercise-error" role="alert">
      <p className="op-field-error">{problem}</p>
      {straight ? (
        <div className="practice-problem-actions">
          <Button onClick={() => practice.setExercise({ pattern: "straight" })}>Use straight notes</Button>
        </div>
      ) : null}
    </div>
  );
}

/** For the drill made from the view on the neck. A set of intervals has none, which is no fault: Hear it plays it. */
export function ScaleProblem(): ReactNode {
  const straight = usePractice((s) => s.exercise.choice.pattern === "straight");
  const intervals = useExplore((s) => s.type === "intervals");
  if (intervals) return <p className="practice-hint">A set of intervals has no drill. Hear it plays the notes; choose a scale, chord or arpeggio to practice one.</p>;
  return <Problem straight={!straight} />;
}

/** For the drill through the keys. */
export function KeysProblem(): ReactNode {
  return <Problem straight={false} />;
}
