import type { AccentRule, ExerciseDirection, ExercisePattern, ExerciseRhythm, PickingStyle } from "@gt/contracts";
import { memo, useId, useRef, useState, type ReactNode } from "react";
import { Button, Choice, FieldButton, Heading, LinkButton, Select, Tick, Toggle } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, type PracticeState } from "../../session";
import { ClickSettings } from "./ClickSettings";
import { ChordSaid } from "./Progression";
import { OpenInPlay } from "./Transport";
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

/**
 * "How to play it": what changes how the drill is played. Under the neck and above the transport, or in the rail
 * beside the music (`rail`, DX-08), where Open in Play is too and the heading is for a reader only.
 */
export function HowToPlay({ rail = false }: { readonly rail?: boolean }): ReactNode {
  const kind = usePractice((s) => s.drill.kind);
  const heading = useId();
  return (
    // In the rail it is the Drill settings landmark's own content, not a region of its own inside it (a11y-dense-d3 6).
    <section className="practice-how" aria-labelledby={rail ? undefined : heading} data-part="how-to-play">
      <Heading level={2} size={24}>
        <span id={heading}>How to play it</span>
      </Heading>
      {kind === "scale" ? <ScaleHow rail={rail} /> : kind === "strumming" ? <StrumHow rail={rail} /> : kind === "keys" ? <KeysHow rail={rail} /> : <ClickHow rail={rail} />}
    </section>
  );
}

function ScaleHow({ rail }: { readonly rail: boolean }): ReactNode {
  const { choice, pick } = usePractice((s) => s.exercise);
  const ready = usePractice((s) => s.drill.problem === null);
  const { practice } = useCommands();
  return (
    <div className="practice-form" data-part="scale-how">
      {/* Pattern and Accents share a row (DX-08). */}
      <div className="practice-pair">
        <Select label="Pattern" options={PATTERNS} value={choice.pattern} onChange={(pattern) => practice.setExercise({ pattern })} />
        <Select label="Accents" options={ACCENTS} value={choice.accent} onChange={(accent) => practice.setExercise({ accent })} />
      </div>
      <RhythmField value={choice.rhythm} onChange={(rhythm) => practice.setExercise({ rhythm })} />
      <Choice legend="Direction" options={DIRECTIONS} value={choice.direction} onChange={(direction) => practice.setExercise({ direction })} />
      <Choice legend="Picking" options={PICKING} value={choice.picking} onChange={(picking) => practice.setExercise({ picking })} />
      <Toggle label="Hammer-ons and pull-offs" checked={choice.legato} onChange={(legato) => practice.setExercise({ legato })} />
      {pick.system === "diagonal" ? <Toggle label="Slide the shifts" checked={choice.slides === true} onChange={(slides) => practice.setExercise({ slides })} /> : null}
      {pick.system === "blues" ? <Toggle label="Connect the boxes" checked={pick.connected} onChange={practice.setConnectBoxes} /> : null}
      {rail ? <hr className="op-rule" /> : null}
      <div className="practice-actions">
        <Button disabled={!ready} onClick={() => practice.saveExercise()}>
          Save to library
        </Button>
        {rail ? <OpenInPlay /> : null}
      </div>
      <LinkButton onClick={() => void practice.showInExplore()}>Back to Explore</LinkButton>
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

const ORDER_WORDS = { fourths: "fourths", fifths: "fifths", "half-steps": "half steps" } as const;

function KeysHow({ rail }: { readonly rail: boolean }): ReactNode {
  const keys = usePractice((s) => s.keys);
  const ready = usePractice((s) => s.drill.problem === null);
  const { practice } = useCommands();
  const { order, bars, start } = keys.choice;
  const startName = keys.names[0] ?? "";
  return (
    <div className="practice-form" data-part="keys-how">
      <p className="practice-hint">{`Twelve keys in ${ORDER_WORDS[order]}, ${String(bars)} bar${bars === 1 ? "" : "s"} in each, starting on ${startName === "" ? start.letter : startName}. Change what goes round with Change.`}</p>
      <div className="practice-actions">
        <Button disabled={!ready} onClick={() => practice.saveExercise()}>
          Save to library
        </Button>
        {rail ? <OpenInPlay /> : null}
      </div>
    </div>
  );
}

function ClickHow({ rail }: { readonly rail: boolean }): ReactNode {
  return (
    <>
      <ClickSettings grid={!rail} />
      {rail ? (
        <div className="practice-actions">
          <OpenInPlay />
        </div>
      ) : null}
    </>
  );
}

type Patterns = PracticeState["strumming"]["patterns"];

function StrumHow({ rail }: { readonly rail: boolean }): ReactNode {
  const { patternId, patterns, what, progression } = usePractice((s) => s.strumming);
  const playable = usePractice((s) => s.drill.problem === null);
  const { practice } = useCommands();
  const [said, setSaid] = useState(false);
  const current = patterns.find((p) => p.id === patternId);
  return (
    <div className="practice-form" data-part="strum-how">
      <PatternList patterns={patterns} patternId={patternId} />
      {current === undefined ? null : <Toggle label="I can play this" checked={current.done} onChange={() => practice.toggleDone(current.id)} />}
      {progression === null ? null : (
        <>
          <Toggle label="Say each chord as it changes" checked={said} onChange={setSaid} />
          <ChordSaid progression={progression} on={said} />
        </>
      )}
      {what === "progression" || rail ? (
        <div className="practice-actions">
          {what === "progression" ? (
            <Button disabled={!playable} onClick={() => practice.saveStrumProgression()}>
              Save to library
            </Button>
          ) : null}
          {rail ? <OpenInPlay /> : null}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every pattern, easiest first, under the name of its level: one radio each, so the arrow keys move through them, and
 * each one row with nothing under its name. Memoised: the sounding slot does not touch it.
 */
const PatternList = memo(function PatternList({ patterns, patternId }: { readonly patterns: Patterns; readonly patternId: string }): ReactNode {
  const { practice } = useCommands();
  const group = useId();
  const levels = [...new Set(patterns.map((p) => p.level))];
  return (
    // A list of choices, not a row: each says whether it can be played, and the levels head their patterns, which a list box could not (UX-01a rule 4, the one list kept).
    <fieldset className="practice-patterns" data-part="patterns" data-list="">
      <legend>Pattern</legend>
      <div className="practice-patterns-list">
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
