import { useState, type ReactNode } from "react";
import type { KeyMode, LabelMode, TuningId } from "@gt/contracts";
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

/** The note and the mode of the key. */
export function KeyPicker(): ReactNode {
  const { state, commands } = useShell();
  const { tonics, tonic, modes, mode } = state.context;
  const current = tonics.findIndex((t) => t.note.letter === tonic.letter && t.note.accidental === tonic.accidental);
  return (
    <>
      <Choice
        legend="Key note"
        options={tonics.map((t, i) => ({ value: i, label: t.label }))}
        value={current}
        onChange={(i) => {
          const chosen = tonics[i];
          if (chosen !== undefined) commands.setKey(chosen.note, mode);
        }}
      />
      <Select<KeyMode> label="Mode" options={modes} value={mode} onChange={(next) => commands.setKey(tonic, next)} />
    </>
  );
}

/** The tuning presets and the capo; what Play has taken from a song is not here to change. */
export function TuningPicker(): ReactNode {
  const { state, commands } = useShell();
  const { context } = state;
  const { problem, check } = useProblem();
  if (context.instrumentLocked) {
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
      <Stepper label="Capo" value={context.vm.capo} min={0} max={MAX_CAPO} format={capoWords} onChange={(fret) => check(commands.setCapo(fret))} />
      {problem}
    </>
  );
}

/** What the markers say. */
export function LabelPicker(): ReactNode {
  const { state, commands } = useShell();
  return <Choice legend="Marker labels" options={LABEL_OPTIONS} value={state.context.labels} onChange={commands.setLabelMode} />;
}
