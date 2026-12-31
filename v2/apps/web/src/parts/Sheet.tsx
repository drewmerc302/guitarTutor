import { useId, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Button, Heading, Lists } from "../design";
import { tabStops } from "../design/focus";
import { sheetOpened } from "./openSheets";

export interface SheetProps {
  open: boolean;
  /** Asked for by the close button, Escape and a press beside the sheet. The sheet closes when `open` turns false. */
  onClose(): void;
  title: string;
  /** The edge it comes from; `middle` is a short message over the middle of the page, whose own buttons close it. */
  from?: "side" | "bottom" | "middle";
  children: ReactNode;
}

/** Tab on the last thing in the sheet goes to the first, and back; the browser would leave the page there. */
function keepIn(e: KeyboardEvent<HTMLDialogElement>): void {
  if (e.key !== "Tab") return;
  const stops = tabStops(e.currentTarget);
  const [first, last] = [stops[0], stops[stops.length - 1]];
  const at = document.activeElement;
  if (e.shiftKey ? at !== first && at !== e.currentTarget : at !== last) return;
  e.preventDefault();
  (e.shiftKey ? last : first)?.focus();
}

function isBeside(e: PointerEvent<HTMLDialogElement>): boolean {
  // Only the dim round the sheet: a control in it must not move away from under the press.
  if (e.target !== e.currentTarget) return false;
  // Such a press ends the slide in, and counts by where the sheet comes to rest: a quick second tap there must not close what the first opened.
  for (const slide of e.currentTarget.getAnimations()) slide.finish();
  const { left, right, top, bottom } = e.currentTarget.getBoundingClientRect();
  return e.clientX < left || e.clientX > right || e.clientY < top || e.clientY > bottom;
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
    const closed = sheetOpened(el);
    return () => {
      closed();
      el.close();
    };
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
            {from === "middle" ? null : <Button onClick={onClose}>Close</Button>}
          </header>
          {/* A sheet has the room for rows, wherever it was opened from. */}
          <Lists on={false}>{children}</Lists>
        </div>
      ) : null}
    </dialog>
  );
}
