import type { ReactNode } from "react";
import type { ShellState } from "../session";
import { LABEL_WORDS, tuningWords } from "./words";

/** The choice a tap opens. */
export type Which = "key" | "tuning" | "labels" | "context";

interface Props {
  context: ShellState["context"];
  /** On Hand the bar is one line, and a tap opens all the choices. */
  oneLine: boolean;
  /** The player's own tuning, while Play shows the song's. */
  own: string | null;
  onPick(pick: Which): void;
}

function Segment({ label, value, onPick }: { label: string; value: string; onPick(): void }): ReactNode {
  return (
    <button type="button" className="shell-seg" aria-haspopup="dialog" onClick={onPick}>
      <span className="shell-seg-label">{label}</span>
      <span className="shell-seg-value">{value}</span>
    </button>
  );
}

/** A part of the bar that only tells: what cannot be changed here is not a button. */
function Told({ label, value, notes }: { label: string; value: string; notes?: readonly string[] }): ReactNode {
  return (
    <div className="shell-seg shell-seg-told">
      <span className="shell-seg-label">{label}</span>
      <span className="shell-seg-value">{value}</span>
      {notes?.map((note) => (
        <span key={note} className="shell-seg-note">
          {note}
        </span>
      ))}
    </div>
  );
}

/** What the tuning line says under a song's own tuning: where it is from, and what comes back after. */
function comesBack(own: string | null, song: string): string {
  if (own === null) return "From the song. Yours come back after Play.";
  return own === song ? "From the song." : `From the song. Yours come back: ${own}`;
}

/** Key, tuning with capo, lens and label mode: what every screen shares, each part one tap from its choice. */
export function ContextBar({ context, oneLine, own, onPick }: Props): ReactNode {
  const { vm, lensTitle, labels, instrumentLocked } = context;
  const tuning = tuningWords(vm);
  if (oneLine) {
    return (
      <button type="button" className="shell-seg shell-line" aria-haspopup="dialog" onClick={() => onPick("context")}>
        <span className="shell-seg-label">{instrumentLocked ? "Key and tuning, from the song" : "Key and tuning"}</span>
        <span className="shell-seg-value">
          {vm.keyLabel}, {tuning}
        </span>
      </button>
    );
  }
  return (
    <div role="group" aria-label="Key, tuning and labels" className="shell-context">
      <Segment label="Key" value={vm.keyLabel} onPick={() => onPick("key")} />
      {instrumentLocked ? (
        <Told label="Tuning" value={tuning} notes={[comesBack(own, tuning)]} />
      ) : (
        <Segment label="Tuning" value={tuning} onPick={() => onPick("tuning")} />
      )}
      {lensTitle === "" ? null : <Told label="Lens" value={lensTitle} />}
      <Segment label="Labels" value={LABEL_WORDS[labels]} onPick={() => onPick("labels")} />
    </div>
  );
}
