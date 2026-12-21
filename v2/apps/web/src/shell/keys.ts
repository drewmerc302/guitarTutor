import type { KeyBinding, KeyPress } from "../session";

/** One block of the key list: the screens its keys work on, and the keys. */
export interface KeyGroup {
  title: string;
  rows: { keys: string; what: string }[];
}

/** The key map as the settings and the "?" sheet show it, one block per set of screens. */
export function keyGroups(_map: readonly KeyBinding[]): KeyGroup[] {
  return [];
}

/** True when a press asks for the key list: "?", with nothing held that belongs to the browser, and not while typing. */
export function wantsKeyList(_press: Pick<KeyPress, "key" | "modified" | "focus" | "repeat">): boolean {
  return false;
}

/** True while a sheet is open: the hands-free keys must not reach the page behind it. */
export function behindSheet(_doc: Pick<Document, "querySelector">): boolean {
  return false;
}
