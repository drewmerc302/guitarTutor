import type { ReactNode } from "react";
import { FieldButton, Readout } from "../design";
import type { ShellState } from "../session";
import { LABEL_WORDS, tuningWords } from "./words";

/** The choice a tap opens. */
export type Which = "key" | "tuning" | "labels" | "context";

interface Props {
  context: ShellState["context"];
  /** On Hand the bar is one line, and a tap opens all the choices. */
  oneLine: boolean;
  /** Play has a title of its own for what the neck shows, with its own controls. */
  showLens: boolean;
  onPick(which: Which): void;
}

/** A part of the bar that opens its choice in a sheet: a field. */
function Segment({ label, value, onPick }: { label: string; value: string; onPick(): void }): ReactNode {
  return <FieldButton caption={label} value={value} aria-haspopup="dialog" onClick={onPick} />;
}

/** A part of the bar that only tells: what cannot be changed here is a readout, not a button. */
function Told({ label, value, note }: { label: string; value: string; note?: string }): ReactNode {
  return (
    <div className="shell-told">
      <Readout caption={label}>{value}</Readout>
      {note === undefined ? null : <span className="shell-told-note">{note}</span>}
    </div>
  );
}

/** The song's own tuning, said once: what the session found the same (strings and capo) says nothing about yours. */
function SongTuning({ context }: { context: ShellState["context"] }): ReactNode {
  const note = context.ownSame ? "From the song" : `From the song. Yours after: ${tuningWords(context.own)}`;
  return <Told label="Tuning" value={tuningWords(context.vm)} note={note} />;
}

/** Key, tuning with capo, what the neck shows and label mode: what every screen shares, each part one tap from its choice. */
export function ContextBar({ context, oneLine, showLens, onPick }: Props): ReactNode {
  const { vm, lensTitle, labels, instrumentLocked } = context;
  const tuning = tuningWords(vm);
  if (oneLine) {
    return (
      <div className="shell-line">
        <FieldButton
          caption={instrumentLocked ? "Key and tuning, from the song" : "Key and tuning"}
          value={`${vm.keyLabel}, ${tuning}`}
          aria-haspopup="dialog"
          onClick={() => onPick("context")}
        />
      </div>
    );
  }
  return (
    <div role="group" aria-label="Key, tuning and labels" className="shell-context">
      <Segment label="Key" value={vm.keyLabel} onPick={() => onPick("key")} />
      {instrumentLocked ? <SongTuning context={context} /> : <Segment label="Tuning" value={tuning} onPick={() => onPick("tuning")} />}
      {showLens && lensTitle !== "" ? <Told label="Showing" value={lensTitle} /> : null}
      <Segment label="Labels" value={LABEL_WORDS[labels]} onPick={() => onPick("labels")} />
    </div>
  );
}
