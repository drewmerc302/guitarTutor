import { useEffect, useState, type ReactNode } from "react";

/** One piece of feedback. A new `id` shows it again, even with the same words. */
export interface ToastMessage {
  id: string | number;
  text: string;
}

export interface ToastProps {
  message: ToastMessage | null;
  /** How long it stays, in milliseconds. */
  ms?: number;
}

/**
 * Feedback for a player whose hands are full ("95 bpm"): large, in the middle
 * of the screen, gone by itself, and never in the way of a tap. Keep it mounted
 * all the time: a screen reader announces what is put into it, once per `id`.
 */
export function Toast({ message, ms = 1500 }: ToastProps): ReactNode {
  const [over, setOver] = useState<ToastMessage["id"] | null>(null);
  const id = message?.id ?? null;
  useEffect(() => {
    if (id === null) return undefined;
    const timer = setTimeout(() => setOver(id), ms);
    return () => clearTimeout(timer);
  }, [id, ms]);
  return (
    <div className="op-toast" role="status">
      {message === null || message.id === over ? null : <p key={message.id}>{message.text}</p>}
    </div>
  );
}
