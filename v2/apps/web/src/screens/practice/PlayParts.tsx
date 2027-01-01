import { useId, useRef, useState, type ReactNode } from "react";
import { Button, inertWhen } from "../../design";
import { Chip, RadioChips } from "../explore";
import { useSay } from "./Status";
import { bpmWords } from "./words";

/** What the pages that play something share: the tempo, and a choice of a few. */

const MINUS = "\u2212";
const STEP = 5;

export interface TempoProps {
  readonly tempo: number;
  readonly slowest: number;
  readonly fastest: number;
  onChange(bpm: number): void;
}

/** The tempo, in steps of five or typed. */
export function Tempo({ tempo, slowest, fastest, onChange }: TempoProps): ReactNode {
  const say = useSay();
  const range = useId();
  const [draft, setDraft] = useState<string | null>(null);
  /** Escape leaves the box without what was typed. */
  const dropped = useRef(false);
  const set = (bpm: number): void => {
    const next = Math.min(fastest, Math.max(slowest, bpm));
    onChange(next);
    say(`${next === bpm ? "" : `${String(bpm)} is too ${bpm > next ? "fast" : "slow"}. `}Tempo ${bpmWords(next)}`);
  };
  const commit = (): void => {
    const typed = draft === null || dropped.current ? "" : draft.trim();
    dropped.current = false;
    setDraft(null);
    if (typed !== "" && Number(typed) !== tempo) set(Number(typed));
  };
  return (
    <div className="practice-tempo-control" role="group" aria-label="Tempo">
      <Button aria-label={`${MINUS}5 bpm slower`} {...inertWhen(tempo <= slowest, () => onChange(tempo - STEP))}>{`${MINUS}5`}</Button>
      <label className="practice-tempo-field">
        <input
          className="op-input practice-tempo-input"
          data-control="field"
          data-part="tempo"
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label="Tempo in beats per minute"
          aria-describedby={range}
          value={draft ?? String(tempo)}
          onFocus={(e) => {
            e.currentTarget.select();
            setDraft(String(tempo));
          }}
          onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.preventDefault();
            dropped.current = e.key === "Escape";
            e.currentTarget.blur();
          }}
        />
        <span className="practice-bpm">bpm</span>
      </label>
      <Button aria-label="+5 bpm faster" {...inertWhen(tempo >= fastest, () => onChange(tempo + STEP))}>
        +5
      </Button>
      <span className="op-hidden" id={range}>
        {`${String(slowest)} to ${String(fastest)} beats per minute`}
      </span>
    </div>
  );
}

/** One choice of a few, as chips under its name. */
export function OneOf<T extends string>({ name, options, value, onChange, children }: { readonly name: string; readonly options: readonly { value: T; label: string }[]; readonly value: T; onChange(value: T): void; readonly children?: ReactNode }): ReactNode {
  return (
    <div className="jam-choice">
      <p className="explore-legend" aria-hidden="true">
        {name}
      </p>
      <RadioChips label={name} className="jam-chips">
        {options.map((o) => (
          <Chip key={o.value} on={o.value === value} onClick={() => onChange(o.value)}>
            {o.label}
          </Chip>
        ))}
      </RadioChips>
      {children}
    </div>
  );
}
