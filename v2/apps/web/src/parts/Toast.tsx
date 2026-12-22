import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "../design";
import { useTopSheet } from "./openSheets";
import { toastMs } from "./words";

/** One piece of feedback. A new `id` shows it again, even with the same words. */
export interface ToastMessage {
  id: string | number;
  text: string;
  /** The note after an add (UX-12b): small, under the top bar, with Undo. */
  undo?: boolean;
}

export interface ToastProps {
  message: ToastMessage | null;
  /** How long it stays, in milliseconds. Left out, long enough to read it. */
  ms?: number;
  /** What the note's Undo does. */
  onUndo?: () => void;
}

/**
 * Feedback for a player whose hands are full ("95 bpm"): large, at the top of
 * the screen, gone by itself, and never in the way of a tap. Keep it mounted
 * all the time: a screen reader announces what is put into it, once per `id`.
 *
 * A message with `undo` is a note instead: about 340 px wide under the top
 * bar, with Undo, the one thing on it that takes a tap. It still goes by itself.
 *
 * It is a popover, to lie over an open sheet, and moves into that sheet, since
 * nothing outside a modal dialog is read out.
 */
export function Toast({ message, ms, onUndo }: ToastProps): ReactNode {
  const id = message?.id ?? null;
  const stay = ms ?? toastMs(message?.text ?? "");
  const [over, setOver] = useState<ToastMessage["id"] | null>(null);
  useEffect(() => {
    if (id === null) return undefined;
    const timer = setTimeout(() => setOver(id), stay);
    return () => clearTimeout(timer);
  }, [id, stay]);

  const sheet = useTopSheet();
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el !== null && !el.matches(":popover-open")) el.showPopover();
  }, [sheet]);

  /** Where the message was announced: moved from there, it is shown but not announced again. */
  const [said, setSaid] = useState({ id, sheet });
  if (said.id !== id) setSaid({ id, sheet });

  const shown = message === null || message.id === over ? null : message;
  const words =
    shown === null ? null : (
      <p key={shown.id} aria-hidden={said.id === id && said.sheet !== sheet ? true : undefined}>
        {shown.text}
      </p>
    );
  const toast = (
    <div ref={box} className="op-toast" role="status" popover="manual">
      {shown?.undo === true ? (
        <div className="op-note">
          {words}
          <Button onClick={onUndo}>Undo</Button>
        </div>
      ) : (
        words
      )}
    </div>
  );
  return sheet === null ? toast : createPortal(toast, sheet);
}
