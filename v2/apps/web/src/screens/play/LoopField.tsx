import { useId, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Button, ChoiceButton, FieldButton, TextField, Tick } from "../../design";
import type { LoopBars } from "../../parts";
import { useCommands, usePlay } from "../../session";
import { usePopup } from "./BarField";

/** The lengths that take one press, in bars. */
export const LENGTHS = [1, 2, 4, 8] as const;

/** Which bars a loop holds, as the loop's control says it. */
export const loopWords = (loop: LoopBars | null): string => (loop === null ? "off" : loop.fromBar === loop.toBar ? `bar ${String(loop.fromBar)}` : `bars ${String(loop.fromBar)} to ${String(loop.toBar)}`);

/** A loop of `bars` bars from `from`; one that would run past the `last` bar stops there. */
export const loopOfLength = (from: number, bars: number, last: number): LoopBars => ({ fromBar: from, toBar: Math.min(last, from + bars - 1) });

/** What is wrong with what the two boxes hold, and which box is at fault. */
export interface WrongLoop {
  wrong: "from" | "to";
  says: string;
}

/** The loop the two boxes ask for, or what is wrong: whole numbers from 1 to the `last` bar, the second not below the first. */
export function readLoop(from: string, to: string, last: number): LoopBars | WrongLoop {
  const read = (text: string): number => (/^\s*\d+\s*$/.test(text) ? Number(text) : 0);
  const [fromBar, toBar] = [read(from), read(to)];
  const bars = (n: number): boolean => n >= 1 && n <= last;
  if (!bars(fromBar) || !bars(toBar)) return { wrong: bars(fromBar) ? "to" : "from", says: `Type a bar from 1 to ${String(last)}` };
  if (toBar < fromBar) return { wrong: "to", says: "The last bar cannot come before the first" };
  return { fromBar, toBar };
}

/** An unseen copy of the longest face of the loop's control (on, with the most figures of bars): it holds its width (J66). */
export function LoopGhost({ most }: { most: string }): ReactNode {
  return (
    <span className="play-loop-ghost" aria-hidden="true">
      <span>Loop</span>
      <span className="play-loop-ghost-state">
        <span className="play-loop-tick" />
        {most}
      </span>
    </span>
  );
}

/**
 * Loop bars from one to another, typed, or a length from the loop's start (the present bar as the form came, where there
 * is no loop). `onDone` is told once a loop has been set.
 */
export function LoopForm({ onDone }: { onDone: () => void }): ReactNode {
  const bar = usePlay((s) => s.transport?.bar ?? 1);
  const last = usePlay((s) => Math.max(1, s.transport?.barCount ?? 1));
  const fromBar = usePlay((s) => s.transport?.loop?.fromBar);
  const toBar = usePlay((s) => s.transport?.loop?.toBar);
  const { play } = useCommands();
  const [opened] = useState(() => bar);
  const [from, setFrom] = useState(() => String(fromBar ?? opened));
  const [to, setTo] = useState(() => String(toBar ?? opened));
  const [wrong, setWrong] = useState<WrongLoop | null>(null);
  const base = fromBar ?? opened;
  // On a late bar more than one length stops at the last bar: the shortest of them is the one that is chosen.
  const chosen = fromBar === undefined ? undefined : LENGTHS.find((n) => loopOfLength(base, n, last).toBar === toBar);
  const set = (loop: LoopBars): void => {
    play.setLoopBars(loop.fromBar, loop.toBar);
    onDone();
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const read = readLoop(from, to, last);
    if ("wrong" in read) setWrong(read);
    else set(read);
  };
  const box = (which: "from" | "to", label: string, name: string, value: string, type: (value: string) => void): ReactNode => (
    <TextField
      label={label}
      aria-label={name}
      inputMode="numeric"
      autoComplete="off"
      value={value}
      error={wrong?.wrong === which ? wrong.says : undefined}
      onChange={(text) => {
        type(text);
        setWrong(null);
      }}
    />
  );
  return (
    <div className="play-loop-form">
      <form className="play-loop-boxes" noValidate onSubmit={submit}>
        {box("from", "Loop bars", "Loop bars from", from, setFrom)}
        {box("to", "to", "Loop bars to", to, setTo)}
        <Button type="submit">Loop</Button>
      </form>
      <div className="play-loop-lengths" role="group" aria-label={`Loop from bar ${String(base)}`}>
        <span className="play-loop-base">{`From bar ${String(base)}`}</span>
        {LENGTHS.map((n) => (
          <ChoiceButton key={n} pressed={n === chosen} onClick={() => set(loopOfLength(base, n, last))}>
            {n === 1 ? "1 bar" : `${String(n)} bars`}
          </ChoiceButton>
        ))}
      </div>
    </div>
  );
}

/**
 * The loop in the row, built as the bar is: a field that says which bars are looped and opens the loop panel over it.
 * `button` is told of the field, which takes the focus when a loop is cleared while one of its ends has it.
 */
export function LoopField({ state, looped, most, button }: { state: string; looped: boolean; most: string; button: RefObject<HTMLElement | null> }): ReactNode {
  const { open, setOpen, box, field, pop } = usePopup((shown) => shown.querySelector("input")?.select());
  const id = useId();
  return (
    <div ref={box} className="play-loop-field">
      <div className="play-loop-toggle">
        <LoopGhost most={most} />
        <FieldButton
          ref={(el: HTMLButtonElement | null) => {
            field.current = el;
            button.current = el;
          }}
          data-part="loop-field"
          // It says on or off and is drawn as a toggle is.
          data-control="toggle"
          data-on={looped ? "" : undefined}
          caption="Loop"
          value={
            <span className="play-loop-state">
              {looped ? <Tick /> : null}
              {state}
            </span>
          }
          aria-label={`Loop ${state}`}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((o) => !o)}
        />
      </div>
      <div ref={pop} id={id} className="play-bar-pop play-loop-pop" role="group" aria-label="Choose a loop" hidden={!open}>
        {open ? (
          <LoopForm
            onDone={() => {
              setOpen(false);
              // The field is in the row, in sight: the page is not scrolled for it (the docked row has the page keep clear of itself).
              field.current?.focus({ preventScroll: true });
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
