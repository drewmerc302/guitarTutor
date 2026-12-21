import type { ReactNode } from "react";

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

export const Toast: (props: ToastProps) => ReactNode = () => null;
