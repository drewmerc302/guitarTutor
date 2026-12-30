import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "../design";
import { useTopSheet } from "./openSheets";

/** One piece of feedback. A new `id` shows it again, even with the same words. */
export interface ToastMessage {
  id: string | number;
  text: string;
  /** The note after an add (UX-12b): small, under the top bar, with Undo. */
  undo?: boolean;
  /** For a player whose hands are full: large, across the top. Everything else is a small line. */
  large?: boolean;
}

export interface ToastProps {
  message: ToastMessage | null;
  /** How long it stays, in milliseconds. Undefined only while there is no message. */
  ms: number | undefined;
  /** What the note's Undo does. */
  onUndo?: () => void;
  /** Told when the note is hovered or has focus inside, and when that ends: its timer waits meanwhile. */
  onHold?: (held: boolean) => void;
}

/** What Undo undoes, in words: "Added Minor blues in B" is "Undo adding Minor blues in B". */
const undoName = (text: string): string => (text.startsWith("Added ") ? `Undo adding ${text.slice(6)}` : "Undo");

/**
 * Feedback for a player whose hands are full ("95 bpm"): large, at the top of
 * the screen, gone by itself, and never in the way of a tap. Keep it mounted
 * all the time: a screen reader announces what is put into it, once per `id`.
 *
 * Only a `large` message is that. The others are a note about 340 px wide under
 * the top bar, and one with `undo` has Undo on it, the one thing that takes a
 * tap. It still goes by itself.
 *
 * It is a popover, to lie over an open sheet, and moves into that sheet, since
 * nothing outside a modal dialog is read out.
 */
export function Toast({ message, ms, onUndo, onHold }: ToastProps): ReactNode {
  const id = message?.id ?? null;
  const [over, setOver] = useState<ToastMessage["id"] | null>(null);
  // A note that is being hovered or has focus inside waits: its Undo must be reachable (WCAG 2.2.1).
  const [pointer, setPointer] = useState(false);
  const [inside, setInside] = useState(false);
  const held = pointer || inside;
  useEffect(() => {
    if (id === null || held || ms === undefined) return undefined;
    const timer = setTimeout(() => setOver(id), ms);
    return () => clearTimeout(timer);
  }, [id, ms, held]);
  useEffect(() => {
    onHold?.(held);
  }, [held, onHold]);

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
  const isNote = shown?.undo === true;

  // Where the focus was when the note came, and whether it is inside the note now: when the note goes the focus is
  // given back there, or to the screen's main region, and never falls to the page (WCAG 2.4.3).
  const trigger = useRef<HTMLElement | null>(null);
  const focused = useRef(false);
  const wasNote = useRef(false);
  useLayoutEffect(() => {
    if (isNote && !wasNote.current) {
      const at = document.activeElement;
      trigger.current = at instanceof HTMLElement && at !== document.body && !box.current?.contains(at) ? at : null;
    }
    if (!isNote && wasNote.current) {
      setPointer(false);
      setInside(false);
      if (focused.current && (document.activeElement === null || document.activeElement === document.body)) {
        const back = trigger.current !== null && trigger.current.isConnected ? trigger.current : document.querySelector<HTMLElement>("main");
        back?.focus({ preventScroll: true });
      }
      focused.current = false;
    }
    wasNote.current = isNote;
  }, [isNote]);
  useEffect(() => {
    if (!isNote || id === null) return undefined;
    // Escape puts the note away when the focus is in it, or when nothing else has claimed the key (an open sheet closes first).
    const escape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (sheet === null || box.current?.contains(document.activeElement) === true) setOver(id);
    };
    // The note never lies over the control that has the focus: when the person moves the focus to one under it, the note goes (WCAG 2.4.11).
    // A focus move the page makes itself (the add that opens Play and puts the focus on its screen) is not theirs: only a key or a press after the note came counts.
    let theirs = false;
    const input = (): void => {
      theirs = true;
    };
    const cover = (event: FocusEvent): void => {
      if (!theirs) return;
      const target = event.target;
      const note = box.current?.querySelector(".op-note")?.getBoundingClientRect();
      if (!(target instanceof Element) || note === undefined || box.current?.contains(target) === true) return;
      const r = target.getBoundingClientRect();
      if (r.width > 0 && r.right > note.left && r.left < note.right && r.bottom > note.top && r.top < note.bottom) setOver(id);
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("focusin", cover);
    document.addEventListener("keydown", input, true);
    document.addEventListener("pointerdown", input, true);
    return () => {
      document.removeEventListener("keydown", input, true);
      document.removeEventListener("pointerdown", input, true);
      document.removeEventListener("keydown", escape);
      document.removeEventListener("focusin", cover);
    };
  }, [isNote, id, sheet]);
  useEffect(() => {
    if (!isNote) return undefined;
    // A press somewhere else is a choice of where the focus is.
    const away = (event: PointerEvent): void => {
      if (!box.current?.contains(event.target as Node)) focused.current = false;
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [isNote]);

  const words =
    shown === null ? null : (
      <p key={shown.id} aria-hidden={said.id === id && said.sheet !== sheet ? true : undefined}>
        {shown.text}
        {isNote ? <span className="op-hidden"> Undo is offered. Press Alt+Z to undo.</span> : null}
      </p>
    );
  const toast = (
    <div ref={box} className="op-toast" role="status" popover="manual">
      {shown !== null && isNote ? (
        <div
          className="op-note"
          onPointerEnter={() => setPointer(true)}
          onPointerLeave={() => setPointer(false)}
          onFocus={() => {
            focused.current = true;
            setInside(true);
          }}
          onBlur={(event) => {
            if (event.relatedTarget !== null) focused.current = false;
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setInside(false);
          }}
        >
          {words}
          <Button aria-label={undoName(shown.text)} aria-keyshortcuts="Alt+Z" onClick={onUndo}>
            Undo
          </Button>
        </div>
      ) : shown === null || shown.large === true ? (
        words
      ) : (
        <div className="op-note" data-plain="">{words}</div>
      )}
    </div>
  );
  return sheet === null ? toast : createPortal(toast, sheet);
}
