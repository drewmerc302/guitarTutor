import type { KeyBinding, KeyPress } from "../session";
import { PLACES, placeName } from "./words";

/** One block of the key list: the screens its keys work on, and the keys. */
export interface KeyGroup {
  title: string;
  rows: { keys: string; what: string }[];
}

function screensWords(screens: readonly KeyBinding["screens"][number][]): string {
  if (screens.length === PLACES.length) return "On every screen";
  const names = PLACES.filter((p) => screens.includes(p.screen)).map((p) => placeName(p.screen));
  const last = names.pop();
  return `On ${names.length === 0 ? "" : `${names.join(", ")} and `}${last ?? ""}`;
}

/** The key map as the settings and the "?" sheet show it, one block per set of screens. */
export function keyGroups(map: readonly KeyBinding[]): KeyGroup[] {
  const groups = new Map<string, KeyGroup>();
  for (const binding of map) {
    const title = screensWords(binding.screens);
    const group = groups.get(title) ?? { title, rows: [] };
    group.rows.push({ keys: binding.keyLabel, what: binding.label });
    groups.set(title, group);
  }
  return [...groups.values()];
}

const TEXT_FOCUS = 'input, select, textarea, [contenteditable=""], [contenteditable="true"], [role="slider"], [role="listbox"], [role="textbox"], [role="combobox"]';
const CONTROL_FOCUS = 'button, a[href], summary, [role="button"]';

/** What the focus is on, as the session's key dispatcher sorts it: a field takes every key, a button or link keeps Space and Enter. */
export function focusOf(target: EventTarget | null): KeyPress["focus"] {
  if (!(target instanceof Element)) return "none";
  if (target.closest(TEXT_FOCUS) !== null) return "text";
  return target.closest(CONTROL_FOCUS) === null ? "none" : "control";
}

/** True when a press asks for the key list: "?", with nothing held that belongs to the browser, and not while typing. */
export const wantsKeyList = ({ key, modified, focus, repeat }: Pick<KeyPress, "key" | "modified" | "focus" | "repeat">): boolean =>
  key === "?" && !modified && !repeat && focus !== "text";

/** True while a sheet is open: the hands-free keys must not reach the page behind it. */
export const behindSheet = (doc: Pick<Document, "querySelector">): boolean => doc.querySelector("dialog[open]") !== null;
