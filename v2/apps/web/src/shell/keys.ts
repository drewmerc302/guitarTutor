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

/**
 * True when a press asks for the key list: "?", with nothing held that belongs to the browser, and not while
 * typing. With the letter and arrow keys off (`letters: false`) the question mark is not one of the keys.
 */
export const wantsKeyList = ({ key, modified, focus, repeat, letters = true }: Pick<KeyPress, "key" | "modified" | "focus" | "repeat"> & { letters?: boolean }): boolean =>
  key === "?" && !modified && !repeat && focus !== "text" && letters;

/** True while a sheet is open: the hands-free keys must not reach the page behind it. */
export const behindSheet = (doc: Pick<Document, "querySelector">): boolean => doc.querySelector("dialog[open]") !== null;

/** The key of a note's Undo, while the note is up: it takes back what was just added or removed. The note names it too (parts/Toast.tsx). */
export const UNDO_KEY = { keys: "Alt+Z", what: "Undo adding or removing, while the note that says so is showing." };

/**
 * True when a press is the undo key of the Added note. Found by the key's place: on a Mac, Alt+Z types another letter.
 * Nothing else may be held, so that the browser's and the system's own chords keep working.
 */
export const wantsUndo = ({ code, altKey, ctrlKey, metaKey, shiftKey, repeat }: Pick<KeyboardEvent, "code" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey" | "repeat">): boolean =>
  code === "KeyZ" && altKey && !ctrlKey && !metaKey && !shiftKey && !repeat;
