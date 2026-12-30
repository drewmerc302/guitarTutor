import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../design";
import { useCommands, usePractice } from "../../session";

/**
 * The note to yourself for next time, on a line that can be changed where it stands. It is kept as it is typed.
 * `offer` is for a page that has a place to write the first one.
 */
export function NoteLine({ offer = false }: { readonly offer?: boolean }): ReactNode {
  const note = usePractice((s) => s.log.nextNote);
  const { practice } = useCommands();
  const [draft, setDraft] = useState<string | null>(null);
  const change = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const editing = draft !== null;
  const was = useRef(editing);
  // The focus goes along: into the box, and when Done takes it away back to the button that opened it.
  useEffect(() => {
    if (was.current === editing) return;
    (editing ? box : change).current?.focus();
    was.current = editing;
  }, [editing]);
  if (draft !== null) {
    return (
      <form
        className="practice-note-line"
        data-part="note-line"
        onSubmit={(e) => {
          e.preventDefault();
          setDraft(null);
        }}
      >
        <input
          ref={box}
          className="op-input"
          data-control="field"
          type="text"
          autoComplete="off"
          aria-label="Note for next time"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            practice.setNextSessionNote(e.target.value);
          }}
        />
        <Button type="submit">Done</Button>
      </form>
    );
  }
  if (note === null && !offer) return null;
  return (
    <div className="practice-note-line" data-part="note-line">
      {note === null ? null : (
        <p>
          <span className="practice-note-label">Your note</span> <bdi>{note}</bdi>
        </p>
      )}
      <Button ref={change} aria-label={note === null ? undefined : "Change your note"} onClick={() => setDraft(note ?? "")}>
        {note === null ? "Write a note for next time" : "Change"}
      </Button>
    </div>
  );
}
