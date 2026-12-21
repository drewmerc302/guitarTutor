import { useId, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Heading } from "../design";

export interface SheetProps {
  open: boolean;
  /** Asked for by the close button, Escape and a press beside the sheet. The sheet closes when `open` turns false. */
  onClose(): void;
  title: string;
  /** The edge it comes from. */
  from?: "side" | "bottom";
  children: ReactNode;
}

/** What Tab stops at. Of a set of radio buttons that is only the chosen one. */
const STOPS = "a[href], button, input:not([type=radio]:not(:checked)), select, textarea, summary, [tabindex]";

/** Tab on the last thing in the sheet goes to the first, and back; the browser would leave the page there. */
function keepIn(e: KeyboardEvent<HTMLDialogElement>): void {
  if (e.key !== "Tab") return;
  const stops = [...e.currentTarget.querySelectorAll<HTMLElement>(STOPS)].filter((s) => s.tabIndex >= 0 && !s.matches(":disabled") && s.getClientRects().length > 0);
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const at = document.activeElement;
  if (e.shiftKey ? at !== first && at !== e.currentTarget : at !== last) return;
  e.preventDefault();
  (e.shiftKey ? last : first)?.focus();
}

function isBeside(e: PointerEvent<HTMLDialogElement>): boolean {
  const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
  return e.target === e.currentTarget && (e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom);
}

/**
 * A sheet over the page: a real modal dialog, so the browser makes the page
 * behind it inert and gives the focus back when it closes.
 */
export function Sheet({ open, onClose, title, from = "side", children }: SheetProps): ReactNode {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!open || el === null) return undefined;
    el.showModal();
    return () => el.close();
  }, [open]);
  return (
    <dialog
      ref={dialog}
      className={`op-sheet op-sheet-${from}`}
      aria-labelledby={heading}
      onCancel={(e) => {
        // A file picker inside the sheet also sends `cancel`, which is not about the sheet.
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        onClose();
      }}
      onKeyDown={keepIn}
      onPointerDown={(e) => {
        if (isBeside(e)) onClose();
      }}
    >
      {open ? (
        <div className="op-sheet-body">
          <header>
            <Heading level={2} size={36}>
              <span id={heading}>{title}</span>
            </Heading>
            <Button onClick={onClose}>Close</Button>
          </header>
          {children}
        </div>
      ) : null}
    </dialog>
  );
}
