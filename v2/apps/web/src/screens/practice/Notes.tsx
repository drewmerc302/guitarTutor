import type { ReactNode } from "react";
import { usePractice } from "../../session";
import { NoteLine } from "./NoteLine";

/** The note to yourself, and why the last thing asked for was refused. `said` is what the page says elsewhere already. */
export function Notes({ said = null }: { readonly said?: string | null }): ReactNode {
  const message = usePractice((s) => (s.messageField === null ? s.message : null));
  return (
    <>
      <NoteLine />
      {message === null || message === said ? null : (
        <p className="op-field-error" role="alert">
          {message}
        </p>
      )}
    </>
  );
}
