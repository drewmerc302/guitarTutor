import type { KeyMode } from "@gt/contracts";
import { useEffect, useRef, type ReactNode } from "react";
import { Select } from "../../design";
import { ChordDiagram } from "../../parts";
import { useCommands, usePracticeBeat, type PracticeState } from "../../session";
import { useSay } from "./Status";

export type StrumProgression = NonNullable<PracticeState["strumming"]["progression"]>;

/** The chord that sounds: the one thing of a progression that moves with the clicks. `null` when the preview is quiet. */
const useSoundingChord = (): number | null => usePracticeBeat((b) => b.strumChord);

/** The chord shown: the one that sounds, and when none does the one the player looked at. */
function useShownChord(progression: StrumProgression, picked: number): number {
  const sounding = useSoundingChord();
  const last = progression.chords.length - 1;
  return Math.min(Math.max(0, sounding ?? picked), Math.max(0, last));
}

/** The key, the mode and the progression to choose, why it cannot be played, and the chords in order with their numerals. */
export function ProgressionLane({
  progression,
  picked,
  onPick,
}: {
  readonly progression: StrumProgression;
  readonly picked: number;
  readonly onPick: (index: number) => void;
}): ReactNode {
  const { practice } = useCommands();
  return (
    <div className="practice-prog" data-part="progression">
      <div className="practice-prog-pick">
        <KeyPick own={progression.key} />
        <Select
          label="Progression"
          options={progression.presets}
          value={progression.presetId}
          onChange={(id) => practice.setStrumProgression(id)}
        />
      </div>
      {progression.error === null ? null : (
        <p className="op-field-error" data-part="progression-error">
          {progression.error}
        </p>
      )}
      <Chords progression={progression} picked={picked} onPick={onPick} />
    </div>
  );
}

/** The key note and the mode: the strumming's own key, set here and nowhere else (UX-03a). */
function KeyPick({ own }: { readonly own: StrumProgression["key"] }): ReactNode {
  const { setStrumKey } = useCommands().practice;
  const label = own.tonics.find((t) => t.note.letter === own.tonic.letter && t.note.accidental === own.tonic.accidental)?.label ?? "";
  return (
    <>
      <Select
        label="Key"
        value={label}
        options={own.tonics.map((t) => ({ value: t.label, label: t.label }))}
        onChange={(chosen) => {
          const found = own.tonics.find((t) => t.label === chosen);
          if (found !== undefined) setStrumKey(found.note, own.mode);
        }}
      />
      <Select<KeyMode> label="Mode" value={own.mode} options={own.modes} onChange={(mode) => setStrumKey(own.tonic, mode)} />
    </>
  );
}

/** How many chords to a row when there are more than six: shared out over two rows, at most six to a row (the style says 6 when this says nothing). */
function perRow(count: number): number | undefined {
  return count <= 6 ? undefined : Math.min(6, Math.ceil(count / 2));
}

/** The chords as a row of buttons that wraps: the one that sounds in reverse, the one looked at with a heavy rule. */
export function Chords({ progression, picked, onPick }: { readonly progression: StrumProgression; readonly picked: number; readonly onPick: (index: number) => void }): ReactNode {
  const sounding = useSoundingChord();
  return (
    <ol className="practice-chords" aria-label="Chords of the progression" data-part="chords" data-cols={perRow(progression.chords.length)}>
      {progression.chords.map((c, i) => (
        <li key={i} className="practice-chord-item">
          <button
            type="button"
            className="practice-chord"
            data-sounding={i === sounding ? "" : undefined}
            data-picked={i === picked ? "" : undefined}
            aria-current={i === sounding ? "step" : undefined}
            aria-pressed={i === picked}
            onClick={() => onPick(i)}
          >
            <span className="practice-chord-numeral" data-part="numeral">
              {c.numeral}
            </span>
            <span className="practice-chord-name" data-part="name">
              {c.name}
            </span>
            {c.bars > 1 ? <span className="practice-chord-bars">{`${String(c.bars)} bars`}</span> : null}
            {i === sounding ? <span className="op-hidden">, sounding</span> : null}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Which chord the diagram is of, and the diagram. */
export function ChordNow({ progression, picked }: { readonly progression: StrumProgression; readonly picked: number }): ReactNode {
  const sounding = useSoundingChord();
  const shown = useShownChord(progression, picked);
  const chord = progression.chords[shown];
  if (chord === undefined) return null;
  return (
    <>
      <p className="practice-chord-now" data-part="chord-now">
        {`Chord ${String(shown + 1)} of ${String(progression.chords.length)}${sounding === null ? "" : ", sounding now"}`}
      </p>
      {chord.diagram === null ? <p>{`${chord.name} cannot be played in this tuning.`}</p> : <ChordDiagram vm={chord.diagram} size="large" mode="play" />}
    </>
  );
}

/** Says the chord that comes, once for each change, when the player asked for it. Draws nothing. */
export function ChordSaid({ progression, on }: { readonly progression: StrumProgression; readonly on: boolean }): ReactNode {
  const at = useSoundingChord();
  const say = useSay();
  const wanted = useRef(on);
  const before = useRef<number | null>(null);
  wanted.current = on;
  useEffect(() => {
    const chord = at === null ? undefined : progression.chords[at];
    if (before.current !== at && chord !== undefined && wanted.current) say(`${chord.name}, ${chord.numeral}`);
    before.current = at;
  }, [at, progression, say]);
  return null;
}
