/** What a new player starts with. */

import type { ExerciseSettings, Key, Profile, Settings } from "@gt/contracts";
import { emptyLog } from "@gt/practice";

export const DEFAULT_KEY: Key = { tonic: { letter: "A", accidental: 0 }, mode: "aeolian" };
export const DEFAULT_TEMPO = 90;

export const DEFAULT_SETTINGS: Settings = {
  lookahead: "next",
  camera: "follow",
  depiction: "across",
  labels: "degree",
  colorBy: "finger",
  orientation: "horizontal",
  handedness: "right",
  latencyMs: 0,
  countIn: 0,
  tuning: [64, 59, 55, 50, 45, 40],
  capo: 0,
};

export const DEFAULT_EXERCISE: ExerciseSettings = {
  pattern: "straight",
  rhythm: "eighths",
  direction: "up-down",
  accent: "beat",
  picking: "alternate",
  legato: false,
};

export const newProfile = (): Profile => ({ schemaVersion: 1, settings: DEFAULT_SETTINGS, practice: emptyLog(), items: {}, savedLenses: [] });
