import { useEffect, useId, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type RefObject, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { Button, FieldButton, inertWhen, TextField } from "../../design";
import { useCommands, usePlay } from "../../session";

interface Popup {
  open: boolean;
  setOpen: Dispatch<SetStateAction<boolean>>;
  /** The field with its steps and its pop-up: a press or the focus outside of it closes. */
  box: RefObject<HTMLDivElement | null>;
  /** The button that opens: `close` gives it the focus back. */
  field: RefObject<HTMLButtonElement | null>;
  pop: RefObject<HTMLDivElement | null>;
  /** Closes and gives the focus back to the button. The page is not scrolled for it (the docked row has the page keep clear of itself). */
  close: () => void;
}

/**
 * A pop-up over a field of the transport: `enter` puts the focus in it when it opens; Escape or a press outside closes it.
 * Escape drops what was typed in it, and a press outside keeps it, as leaving a box does elsewhere. `out`: the field is put
 * away, and the pop-up closes with the focus left where it is.
 */
export function usePopup(enter: (pop: HTMLDivElement) => void, out = false): Popup {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const first = useRef(enter);
  first.current = enter;
  const close = (): void => {
    setOpen(false);
    field.current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    if (out) setOpen(false);
  }, [out]);
  useEffect(() => {
    if (open && pop.current !== null) first.current(pop.current);
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e: PointerEvent): void => {
      if (e.target instanceof Node && box.current?.contains(e.target) === true) return;
      // A box that is taken out of the page sends no blur: it is left first, so that what was typed in it counts.
      const active = document.activeElement;
      if (active instanceof HTMLElement && pop.current?.contains(active) === true) active.blur();
      setOpen(false);
    };
    const leave = (e: FocusEvent): void => {
      if (e.relatedTarget instanceof Node && box.current?.contains(e.relatedTarget) !== true) setOpen(false);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      // Closed before the focus moves, so that the box is gone when it would be left: what was typed goes with it.
      flushSync(() => setOpen(false));
      field.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    const node = box.current;
    node?.addEventListener("focusout", leave);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      node?.removeEventListener("focusout", leave);
    };
  }, [open]);
  return { open, setOpen, box, field, pop, close };
}

/** The present bar and the last one, both from 1, and the way to another. */
export interface BarPlace {
  bar: number;
  last: number;
  /** The bar of the first note. */
  first?: number;
  onBar: (bar: number) => void;
}

/** The place of the piece in the player. */
export function usePlayBar(): BarPlace {
  const bar = usePlay((s) => s.transport?.bar ?? 1);
  const last = usePlay((s) => Math.max(1, s.transport?.barCount ?? 1));
  const first = usePlay((s) => s.songMap?.start ?? 1);
  const { play } = useCommands();
  return { bar, last, first, onBar: play.seekBar };
}

/**
 * Go to bar: a box for the number (the present bar in it as it comes), Go, and, for a track that comes in late, the bar
 * of its first note. `onGone` is told once the piece has been sent there.
 */
export function BarForm({ bar, last, first = 1, onBar, onGone }: BarPlace & { onGone: () => void }): ReactNode {
  const [text, setText] = useState(() => String(bar));
  const [wrong, setWrong] = useState(false);
  const go = (to: number): void => {
    onBar(to);
    onGone();
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const to = /^\s*\d+\s*$/.test(text) ? Number(text) : 0;
    if (to >= 1 && to <= last) go(to);
    else setWrong(true);
  };
  return (
    <form className="play-bar-form" noValidate onSubmit={submit}>
      <TextField
        label="Go to bar"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        error={wrong ? `Type a bar from 1 to ${String(last)}` : undefined}
        onChange={(value) => {
          setText(value);
          setWrong(false);
        }}
      />
      <Button type="submit">Go</Button>
      {first > 1 ? <Button onClick={() => go(first)}>{`First note, bar ${String(first)}`}</Button> : null}
    </form>
  );
}

/**
 * The bar, built as the speed is: the bar before, the bar as a field that opens Go to bar in a pop-up, and the bar
 * after. The field changes as the piece plays and is not said by itself. `out`: the row has no room, and it is put away.
 * `onStep` goes a bar on or back where that is not simply the next number, as far as the bar `end`.
 */
export function BarField({ out, onStep, end, ...at }: BarPlace & { out: boolean; onStep?: (by: 1 | -1) => void; end?: number }): ReactNode {
  const { bar, last, onBar } = at;
  const step = onStep ?? ((by: 1 | -1) => onBar(bar + by));
  const { open, setOpen, box, field, pop, close } = usePopup((shown) => shown.querySelector("input")?.select(), out);
  const id = useId();
  const value = `${String(bar)} of ${String(last)}`;
  // As wide for bar 1 as for the widest the piece has: an unseen copy of that holds the room.
  const widest = `${"8".repeat(String(last).length)} of ${String(last)}`;
  return (
    <div ref={box} className="play-bar-field" data-out={out ? "" : undefined}>
      <Button aria-label="Previous bar" {...inertWhen(bar <= 1, () => step(-1))}>
        {"\u2039"}
      </Button>
      <FieldButton
        ref={field}
        caption="Bar"
        value={
          <span className="play-stack" data-other={widest}>
            <span>{value}</span>
          </span>
        }
        aria-label={`Bar ${value}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      />
      <Button aria-label="Next bar" {...inertWhen(bar >= (end ?? last), () => step(1))}>
        {"\u203a"}
      </Button>
      <div ref={pop} id={id} className="play-bar-pop" role="group" aria-label="Choose a bar" hidden={!open}>
        {open ? <BarForm {...at} onGone={close} /> : null}
      </div>
    </div>
  );
}
