import { useEffect, useState, type ReactNode } from "react";
import { TextField } from "../../design";
import { useCommands, usePractice } from "../../session";
import { ProgressionLane } from "./Progression";
import { useFieldError } from "./Status";

/** What is strummed: the chord, typed, or the key and the progression. Which of the two it is, is chosen under Show. */
export function StrumWhat(): ReactNode {
  const { chordName, progression } = usePractice((s) => s.strumming);
  return progression === null ? <ChordField name={chordName} /> : <ProgressionLane progression={progression} />;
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
