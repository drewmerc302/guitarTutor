import type { ReactNode } from "react";
import { usePractice } from "../../session";

/** The note from last time, and why the last thing asked for was refused. `said` is what the page says elsewhere already. */
export function Notes({ said = null }: { readonly said?: string | null }): ReactNode {
  const message = usePractice((s) => (s.messageField === null ? s.message : null));
  const note = usePractice((s) => s.log.nextNote);
  return (
    <>
      {note === null ? null : (
        <p className="practice-next-note" data-part="next-note">
          <span className="practice-next-note-label">Your note from last time</span>
          <bdi>{note}</bdi>
        </p>
      )}
      {message === null || message === said ? null : (
        <p className="op-field-error" role="alert">
          {message}
        </p>
      )}
    </>
  );
}
