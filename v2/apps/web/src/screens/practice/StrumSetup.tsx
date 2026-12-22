import { useEffect, useState, type ReactNode } from "react";
import { Choice, TextField } from "../../design";
import { useCommands, usePractice } from "../../session";
import { ProgressionLane } from "./Progression";
import { useFieldError } from "./Status";

/** What to strum: one chord, or a progression with its own key. Both are chosen here, in the picker, and nowhere else. */
export function StrumWhat(): ReactNode {
  const { chordName, what, progression } = usePractice((s) => s.strumming);
  const { practice } = useCommands();
  const [looked, setLooked] = useState(0);
  const picked = progression === null ? 0 : Math.min(looked, Math.max(0, progression.chords.length - 1));
  return (
    <>
      <Choice
        legend="What to strum"
        options={[
          { value: "chord", label: "One chord" },
          { value: "progression", label: "A progression" },
        ]}
        value={what}
        onChange={(next) => practice.setStrumWhat(next)}
      />
      {progression === null ? <ChordField name={chordName} /> : <ProgressionLane progression={progression} picked={picked} onPick={setLooked} />}
    </>
  );
}

/** The chord to strum, typed. It counts from Enter or on leaving the box; what is wrong with it is said under the box. */
export function ChordField({ name }: { readonly name: string }): ReactNode {
  const { practice } = useCommands();
  const [draft, setDraft] = useState(name);
  const wrong = useFieldError();
  useEffect(() => setDraft(name), [name]);
  const commit = (): void => {
    const typed = draft.trim();
    if (typed === "" || typed === name) return;
    const r = practice.setStrumChord(typed);
    if (r.ok) wrong.clear();
    else if (r.field === "chord") wrong.show(r.message);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <TextField
        label="Chord"
        hint="Write it like Am7"
        value={draft}
        error={wrong.text}
        onChange={(value) => {
          setDraft(value);
          wrong.clear();
        }}
        onBlur={commit}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
    </form>
  );
}
