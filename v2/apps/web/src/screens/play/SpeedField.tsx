import { useId, type ReactNode } from "react";
import { Button, ChoiceButton, FieldButton } from "../../design";
import { inertWhen, usePopup } from "./BarField";

const MINUS = "\u2212";

/** The speeds that take one tap; the steps reach the rest. */
export const PRESETS: readonly { value: number; label: string }[] = [
  { value: 50, label: "50%" },
  { value: 75, label: "75%" },
  { value: 100, label: "100%" },
];

interface SpeedStep {
  off: boolean;
  go: () => void;
}

export interface SpeedFieldProps {
  /** How fast it goes, in whole beats a minute. */
  bpm: number;
  /** The same as a share of the song's own tempo; `null` where that is not known, and there are no shares to choose. */
  percent: number | null;
  onPercent: (percent: number) => void;
  down: SpeedStep;
  up: SpeedStep;
  /** What else the pop-up holds: a box to type the tempo in. */
  children?: ReactNode;
}

/**
 * The speed (CX-05): a step down, the speed as a field (its caption over its value, in bpm for every song) that opens the
 * presets, 50, 75 and 100 percent, in a pop-up over the row, and a step up. The speed is said again to a screen reader
 * when it changes, by an output of its own that nobody sees. Escape, a press outside, or a choice closes the pop-up.
 */
export function SpeedField({ bpm, percent, onPercent, down, up, children }: SpeedFieldProps): ReactNode {
  // Opened, the focus goes to the preset that is chosen (or the first), so that Tab and the arrows start there.
  const { open, setOpen, box, field, pop } = usePopup((shown) => (shown.querySelector<HTMLElement>('[aria-pressed="true"]') ?? shown.querySelector<HTMLElement>("button, input"))?.focus());
  const hint = useId();
  const id = useId();
  const words = `${String(bpm)} bpm`;
  return (
    <div ref={box} className="play-speed" data-flow="">
      <Button aria-label={`${MINUS} Decrease speed`} {...inertWhen(down.off, down.go)}>
        {MINUS}
      </Button>
      <FieldButton
        ref={field}
        caption="Speed"
        value={
          // As wide for 60 as for 120: an unseen copy of the widest holds the room.
          <span className="play-stack" data-other="888 bpm">
            <span>{words}</span>
          </span>
        }
        aria-label={`Speed ${words}`}
        aria-describedby={percent === null ? undefined : hint}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      />
      <Button aria-label="+ Increase speed" {...inertWhen(up.off, up.go)}>
        +
      </Button>
      {percent === null ? null : (
        <span id={hint} className="play-hidden">
          Choose 50, 75 or 100 percent
        </span>
      )}
      <output className="play-hidden">{words}</output>
      {/* Always drawn, out of sight until it is opened: what is in it is there to be read in the page as the presets are. */}
      <div ref={pop} id={id} className="play-speed-pop" role="group" aria-label="Speed presets" hidden={!open}>
        {percent === null
          ? null
          : PRESETS.map((p) => (
              <ChoiceButton
                key={p.value}
                pressed={p.value === percent}
                onClick={() => {
                  // Choosing the speed it already has closes the pop-up too.
                  if (p.value !== percent) onPercent(p.value);
                  setOpen(false);
                  field.current?.focus();
                }}
              >
                {p.label}
              </ChoiceButton>
            ))}
        {open ? children : null}
      </div>
    </div>
  );
}
