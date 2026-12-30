import type { AccentRule, ExerciseDirection, ExercisePattern, ExerciseRhythm, PickingStyle } from "@gt/contracts";
import { useRef, useState, type ReactNode } from "react";
import { Choice, FieldButton, Select, Toggle, useLists } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, useExplore, usePractice } from "../../session";
import { ChordSaid } from "./Progression";
import { StrumField } from "./StrumField";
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

/** How to play the drill of a scale: a row over the transport or, where that has no room, in the transport's More. */
export function ScaleHow(): ReactNode {
  const none = useExplore((s) => s.type === "intervals");
  const { choice, shape, connected } = usePractice((s) => s.exercise);
  const { practice } = useCommands();
  if (none) return null;
  return (
    <div className="practice-how-row" role="group" aria-label="How to play it" data-part="scale-how">
      <Select label="Note order" options={PATTERNS} value={choice.pattern} onChange={(pattern) => practice.setExercise({ pattern })} />
      <Select label="Accents" options={ACCENTS} value={choice.accent} onChange={(accent) => practice.setExercise({ accent })} />
      <RhythmField value={choice.rhythm} onChange={(rhythm) => practice.setExercise({ rhythm })} />
      <Choice legend="Direction" options={DIRECTIONS} value={choice.direction} onChange={(direction) => practice.setExercise({ direction })} />
      <Choice legend="Picking" options={PICKING} value={choice.picking} onChange={(picking) => practice.setExercise({ picking })} />
      <Toggle label="Hammer-ons and pull-offs" checked={choice.legato} onChange={(legato) => practice.setExercise({ legato })} />
      {shape === "diagonal" ? <Toggle label="Slide the shifts" checked={choice.slides === true} onChange={(slides) => practice.setExercise({ slides })} /> : null}
      {shape === "blues" ? <Toggle label="Connect the boxes" checked={connected} onChange={practice.setConnectBoxes} /> : null}
    </div>
  );
}

/**
 * Rhythm is a field (DX-08): its name and the rhythm chosen, which opens the five rhythms. A press on one picks it and
 * closes them; the arrow keys move through them and leave them open, Escape or Close closes.
 */
function RhythmField({ value, onChange }: { readonly value: ExerciseRhythm; readonly onChange: (rhythm: ExerciseRhythm) => void }): ReactNode {
  const [open, setOpen] = useState(false);
  const pressed = useRef(false);
  const label = RHYTHM_LABELS[value];
  return (
    <div className="op-field practice-rhythm">
      <span className="op-header" aria-hidden="true">
        Rhythm
      </span>
      <FieldButton value={label} aria-haspopup="dialog" aria-label={`Rhythm: ${label}`} data-part="rhythm" onClick={() => setOpen(true)} />
      <Sheet open={open} onClose={() => setOpen(false)} title="Rhythm" from="bottom">
        <div
          className="practice-more"
          role="presentation"
          onPointerDown={() => {
            pressed.current = true;
          }}
          onKeyDown={() => {
            pressed.current = false;
          }}
        >
          <Choice
            legend="Rhythm"
            options={RHYTHMS}
            value={value}
            onChange={(rhythm) => {
              onChange(rhythm);
              if (pressed.current) setOpen(false);
              pressed.current = false;
            }}
          />
        </div>
      </Sheet>
    </div>
  );
}

/** The strumming pattern, and what goes with it. `spoken` offers to say the chords of the progression as they change. */
export function StrumHow({ spoken = false }: { readonly spoken?: boolean }): ReactNode {
  const { patternId, patterns, progression } = usePractice((s) => s.strumming);
  const { practice } = useCommands();
  const [said, setSaid] = useState(false);
  const current = patterns.find((p) => p.id === patternId);
  const lists = useLists();
  return (
    <div className="practice-form" data-part="strum-how">
      <StrumField />
      {current === undefined ? null : <Toggle label="I can play this" checked={current.done} onChange={() => practice.toggleDone(current.id)} />}
      {spoken ? (
        <>
          <Toggle label={lists ? "Say each chord" : "Say each chord as it changes"} checked={said} onChange={setSaid} />
          <ChordSaid progression={progression} on={said} />
        </>
      ) : null}
    </div>
  );
}
