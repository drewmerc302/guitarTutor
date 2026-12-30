/** The key each screen owns (UX-03a): reading one back from the device, and saying it in words for the screen. */

import type { Key, KeyMode, NoteName } from "@gt/contracts";
import { progressionVM } from "@gt/viewmodels";
import { MODES, tonicsOf } from "./music";
import type { KeyChoice } from "./types";

/** What a new player starts with: A minor, the key the app was in before each screen had its own. */
export const FIRST_KEY: Key = { tonic: { letter: "A", accidental: 0 }, mode: "aeolian" };

const LETTERS = "ABCDEFG";

/** The note of a stored value, or `undefined` when it is not one. */
export function readNote(value: unknown): NoteName | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { letter, accidental } = value as { letter?: unknown; accidental?: unknown };
  if (typeof letter !== "string" || letter.length !== 1 || !LETTERS.includes(letter)) return undefined;
  if (accidental !== -2 && accidental !== -1 && accidental !== 0 && accidental !== 1 && accidental !== 2) return undefined;
  return { letter: letter as NoteName["letter"], accidental };
}

/** The key of a stored value, or `undefined` when it is not one: what a device keeps is never believed without a look. */
export function readKey(value: unknown): Key | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const tonic = readNote((value as { tonic?: unknown }).tonic);
  const mode = (value as { mode?: unknown }).mode;
  if (tonic === undefined || typeof mode !== "string" || !MODES.some((m) => m.value === mode)) return undefined;
  return { tonic, mode: mode as KeyMode };
}

/** The text a screen kept, as JSON, or `undefined` when there is none or it is not JSON. */
export function readJson(text: string | null): unknown {
  if (text === null) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** A key as its screen shows it. */
export function keyChoice(key: Key): KeyChoice {
  return { tonic: key.tonic, mode: key.mode, label: progressionVM(key, [], null).keyLabel, tonics: tonicsOf(key), modes: MODES };
}
