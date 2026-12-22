import type { KeyPress } from "./types";

const TEXT_FOCUS = 'input:not([type="checkbox"]), select, textarea, [contenteditable=""], [contenteditable="true"], [role="slider"], [role="listbox"], [role="textbox"], [role="combobox"]';
const CONTROL_FOCUS = 'button, a[href], summary, [role="button"], input[type="checkbox"]';

/** What the focus is on, as the key dispatcher sorts it: a field takes every key, a button, link or toggle keeps Space and Enter. */
export function focusOf(target: EventTarget | null): KeyPress["focus"] {
  if (typeof Element === "undefined" || !(target instanceof Element)) return "none";
  if (target.closest(TEXT_FOCUS) !== null) return "text";
  return target.closest(CONTROL_FOCUS) === null ? "none" : "control";
}
