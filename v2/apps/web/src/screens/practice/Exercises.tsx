import type { ExerciseDirection, ExercisePattern, ExerciseRhythm, AccentRule, PickingStyle } from "@gt/contracts";
import type { ReactNode } from "react";
import { Button, Checkbox, Choice, Disclosure, Heading, Select } from "../../design";
import { TabRibbon } from "../../parts";
import { useCommands, usePractice } from "../../session";
import { useWidth } from "./useWidth";
import { ACCENT_LABELS, DIRECTION_LABELS, PATTERN_LABELS, RHYTHM_LABELS } from "./words";

/** The options of a picker, in the order of its label table. */
function optionsOf<T extends string>(labels: Readonly<Record<T, string>>): { value: T; label: string }[] {
  return (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
}

const PATTERNS = optionsOf<ExercisePattern>(PATTERN_LABELS);
const RHYTHMS = optionsOf<ExerciseRhythm>(RHYTHM_LABELS);
const DIRECTIONS = optionsOf<ExerciseDirection>(DIRECTION_LABELS);
const ACCENTS = optionsOf<AccentRule>(ACCENT_LABELS);
const PICKING: readonly { value: PickingStyle; label: string }[] = [
  { value: "alternate", label: "Alternate" },
  { value: "economy", label: "Economy" },
];

const notes = (n: number): string => `${String(n)} note${n === 1 ? "" : "s"}`;
const bars = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;

/**
 * An exercise made from the lens and position of Explore: what it is called,
 * its first bars as tab, the settings that change it, and what to do with it.
 */
export function Exercises(): ReactNode {
  const { lensTitle, choice, summary, preview, error } = usePractice((s) => s.exercise);
  const { practice } = useCommands();
  const [host, width] = useWidth<HTMLDivElement>();
  const ready = summary !== null && preview !== null && error === null;
  return (
    <div className="practice-exercises">
      <div className="practice-exercise-head">
        {summary === null ? (
          <Heading level={2} size={36}>
            {`Over ${lensTitle}`}
          </Heading>
        ) : (
          <>
            <Heading level={2} size={36}>
              <span data-part="exercise-name">{summary.title}</span>
            </Heading>
            <p className="practice-exercise-size">{`${notes(summary.noteCount)} in ${bars(summary.bars)} at ${String(summary.bpm)} bpm`}</p>
          </>
        )}
        {ready ? (
          <a className="practice-link" href="#/explore">
            Change lens in Explore
          </a>
        ) : null}
      </div>
      {error === null ? null : (
        <div className="practice-problem" data-part="exercise-error" role="alert">
          <p className="op-field-error">{error}</p>
          <div className="practice-problem-actions">
            {choice.pattern === "straight" ? null : <Button onClick={() => practice.setExercise({ pattern: "straight" })}>Use straight notes</Button>}
            <a className="op-button practice-linkbutton" href="#/explore">
              Choose another lens in Explore
            </a>
          </div>
        </div>
      )}
      <div ref={host} className="practice-preview">
        {preview === null ? null : <TabRibbon form="still" ribbon={preview.ribbon} span={preview.span} width={width} title="First bars of the exercise" />}
      </div>
      <div className="practice-exercise-controls">
        <Select label="Pattern" options={PATTERNS} value={choice.pattern} onChange={(pattern) => practice.setExercise({ pattern })} />
        <Select label="Accents" options={ACCENTS} value={choice.accent} onChange={(accent) => practice.setExercise({ accent })} />
        <Choice legend="Rhythm" options={RHYTHMS} value={choice.rhythm} onChange={(rhythm) => practice.setExercise({ rhythm })} />
        <Choice legend="Direction" options={DIRECTIONS} value={choice.direction} onChange={(direction) => practice.setExercise({ direction })} />
      </div>
      <Disclosure summary="Picking and hammer-ons" defaultOpen>
        <div className="practice-exercise-picking">
          <Choice legend="Picking" options={PICKING} value={choice.picking} onChange={(picking) => practice.setExercise({ picking })} />
          <Checkbox label="Hammer-ons and pull-offs" checked={choice.legato} onChange={(legato) => practice.setExercise({ legato })} />
        </div>
      </Disclosure>
      <div className="practice-actions">
        <Button kind="solid" large disabled={!ready} onClick={() => practice.openInPlayer("exercise")}>
          Open in player
        </Button>
        <Button disabled={!ready} onClick={() => practice.saveExercise()}>
          Save to library
        </Button>
      </div>
    </div>
  );
}
