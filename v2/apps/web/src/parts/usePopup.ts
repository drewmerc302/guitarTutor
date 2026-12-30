import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import { flushSync } from "react-dom";

export interface Popup {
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
 * A pop-up over a field or a button: `enter` puts the focus in it when it opens; Escape or a press outside closes it.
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
