import type { AccentRule, ExerciseDirection, ExercisePattern, ExerciseRhythm, PickingStyle } from "@gt/contracts";
import { memo, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Choice, FieldButton, Select, Tick, Toggle, useLists } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, useExplore, usePractice, type PracticeState } from "../../session";
import { ChordSaid } from "./Progression";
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
      <Select label="Pattern" options={PATTERNS} value={choice.pattern} onChange={(pattern) => practice.setExercise({ pattern })} />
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

type Patterns = PracticeState["strumming"]["patterns"];

/** The strumming patterns, and what goes with the one chosen. `spoken` offers to say the chords of the progression as they change. */
export function StrumHow({ spoken = false }: { readonly spoken?: boolean }): ReactNode {
  const { patternId, patterns, progression } = usePractice((s) => s.strumming);
  const { practice } = useCommands();
  const [said, setSaid] = useState(false);
  const current = patterns.find((p) => p.id === patternId);
  const lists = useLists();
  return (
    <div className="practice-form" data-part="strum-how">
      {lists ? (
        <Select
          label="Pattern"
          options={patterns.map((p) => ({ value: p.id, label: p.done ? `${p.name}, can play this` : p.name, group: `Level ${String(p.level)}` }))}
          value={patternId}
          onChange={practice.setPattern}
        />
      ) : (
        <PatternList patterns={patterns} patternId={patternId} />
      )}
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

/**
 * Every pattern, easiest first, under the name of its level: one radio each, so the arrow keys move through them, and
 * each one row with nothing under its name. Memoised: the sounding slot does not touch it.
 */
export const PatternList = memo(function PatternList({ patterns, patternId }: { readonly patterns: Patterns; readonly patternId: string }): ReactNode {
  const { practice } = useCommands();
  const group = useId();
  const levels = [...new Set(patterns.map((p) => p.level))];
  // The one that is chosen is in sight in the list, which scrolls by itself; the page stays where it is.
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = list.current;
    const row = el?.querySelector("input:checked")?.closest("label");
    if (el === null || row === null || row === undefined) return;
    const top = row.getBoundingClientRect().top - el.getBoundingClientRect().top;
    if (top < 0 || top + row.offsetHeight > el.clientHeight) el.scrollTop += top - (el.clientHeight - row.offsetHeight) / 2;
  }, [patternId]);
  return (
    // A list of choices, not a row: each says whether it can be played, and the levels head their patterns, which a list box could not (UX-01a rule 4, the one list kept).
    <fieldset className="practice-patterns" data-part="patterns" data-list="">
      <legend>Pattern</legend>
      <div ref={list} className="practice-patterns-list">
        {levels.map((level) => (
          <div key={level} className="practice-pattern-level-group" role="group" aria-labelledby={`${group}-level-${String(level)}`}>
            <p className="practice-pattern-level" id={`${group}-level-${String(level)}`}>{`Level ${String(level)}`}</p>
            {patterns
              .filter((p) => p.level === level)
              .map((p) => (
                <label key={p.id} className="practice-pattern" data-control="choice" data-row="">
                  <input type="radio" name={group} checked={p.id === patternId} onChange={() => practice.setPattern(p.id)} />
                  <span className="practice-pattern-row">
                    <Tick />
                    <span className="practice-pattern-name">{p.name}</span>
                    {p.done ? <span className="practice-pattern-done">can play this</span> : null}
                  </span>
                </label>
              ))}
          </div>
        ))}
      </div>
    </fieldset>
  );
});
