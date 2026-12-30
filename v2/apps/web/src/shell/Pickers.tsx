import { useState, type ReactNode } from "react";
import type { LabelMode, TuningId } from "@gt/contracts";
import { Choice, Select, Stepper } from "../design";
import { useShell, type Outcome } from "../session";
import { LABEL_WORDS, capoWords } from "./words";

const CUSTOM = "custom";
const MAX_CAPO = 12;

const LABEL_OPTIONS = (Object.keys(LABEL_WORDS) as LabelMode[]).map((value) => ({ value, label: LABEL_WORDS[value] }));

/** What a refused command said, to show under the control that asked. */
function useProblem(): { problem: ReactNode; check(outcome: Outcome): void } {
  const [text, setText] = useState<string | null>(null);
  return {
    problem: text === null ? null : (
      <p role="alert" className="shell-problem">
        {text}
      </p>
    ),
    check: (outcome) => setText(outcome.ok ? null : outcome.message),
  };
}

/** The tuning presets and the capo; what Play has taken from a song is not here to change. */
export function TuningPicker(): ReactNode {
  const { state, commands } = useShell();
  const context = state.instrument;
  const { problem, check } = useProblem();
  if (context.locked) {
    return <p>This song brings its own tuning and capo. Yours come back when you leave Play.</p>;
  }
  const options: { value: TuningId | typeof CUSTOM; label: string }[] = [...context.tunings];
  if (context.tuningId === null) options.push({ value: CUSTOM, label: "Custom" });
  return (
    <>
      <Select
        label="Tuning"
        options={options}
        value={context.tuningId ?? CUSTOM}
        onChange={(id) => {
          if (id !== CUSTOM) check(commands.setTuning(id));
        }}
      />
      <Stepper label="Capo" value={context.capo} min={0} max={MAX_CAPO} format={capoWords} onChange={(fret) => check(commands.setCapo(fret))} />
      {problem}
    </>
  );
}

/** What the markers say. */
export function LabelPicker(): ReactNode {
  const { state, commands } = useShell();
  const { chords, scales } = state.settings.labels;
  return (
    <>
      <Choice legend="Chords, triads and songs" options={LABEL_OPTIONS} value={chords} onChange={(mode) => commands.setLabelMode(mode, "chords")} />
      <Choice legend="Scales, arpeggios and intervals" options={LABEL_OPTIONS} value={scales} onChange={(mode) => commands.setLabelMode(mode, "scales")} />
    </>
  );
}
