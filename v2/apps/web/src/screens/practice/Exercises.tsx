import type { ExerciseDirection, ExercisePattern, ExerciseRhythm, AccentRule, PickingStyle } from "@gt/contracts";
import type { ReactNode } from "react";
import { Button, Choice, Disclosure, Heading, LinkButton, Select, Toggle } from "../../design";
import { useCommands, usePractice } from "../../session";
import { NeckSetup } from "../setup";
import { ExerciseNeck } from "./ExerciseNeck";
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
 * the exercise on a neck over its tab (it plays there), the settings that
 * change it, and what to do with it.
 */
export function Exercises(): ReactNode {
  const { lensTitle, root, choice, summary, preview, error } = usePractice((s) => s.exercise);
  const { practice } = useCommands();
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
        {ready ? <LinkButton onClick={() => void practice.showInExplore()}>Back to Explore</LinkButton> : null}
      </div>
      {error === null ? null : (
        <div className="practice-problem" data-part="exercise-error" role="alert">
          <p className="op-field-error">{error}</p>
          <div className="practice-problem-actions">
            {choice.pattern === "straight" ? null : <Button onClick={() => practice.setExercise({ pattern: "straight" })}>Use straight notes</Button>}
            <LinkButton onClick={() => void practice.showInExplore()}>Back to Explore</LinkButton>
          </div>
        </div>
      )}
      {ready ? <ExerciseNeck /> : null}
      <NeckSetup />
      <div className="practice-exercise-controls">
        <Select
          label="Root"
          options={root.notes.map((n) => ({ value: n.label, label: n.label }))}
          value={root.label}
          onChange={(label) => {
            const found = root.notes.find((n) => n.label === label);
            if (found !== undefined) practice.setExerciseRoot(found.note);
          }}
        />
        <Select label="Pattern" options={PATTERNS} value={choice.pattern} onChange={(pattern) => practice.setExercise({ pattern })} />
        <Select label="Accents" options={ACCENTS} value={choice.accent} onChange={(accent) => practice.setExercise({ accent })} />
        <Choice legend="Rhythm" options={RHYTHMS} value={choice.rhythm} onChange={(rhythm) => practice.setExercise({ rhythm })} />
        <Choice legend="Direction" options={DIRECTIONS} value={choice.direction} onChange={(direction) => practice.setExercise({ direction })} />
      </div>
      <Disclosure summary="Picking and hammer-ons" defaultOpen>
        <div className="practice-exercise-picking">
          <Choice legend="Picking" options={PICKING} value={choice.picking} onChange={(picking) => practice.setExercise({ picking })} />
          <Toggle label="Hammer-ons and pull-offs" checked={choice.legato} onChange={(legato) => practice.setExercise({ legato })} />
        </div>
      </Disclosure>
      <div className="practice-actions">
        <Button large disabled={!ready} onClick={() => practice.openInPlayer("exercise")}>
          Open in Play
        </Button>
        <Button disabled={!ready} onClick={() => practice.saveExercise()}>
          Save to library
        </Button>
      </div>
    </div>
  );
}
