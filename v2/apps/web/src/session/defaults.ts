/** What a new player starts with. */

import type { ExerciseSettings, LabelMode, Profile, Settings } from "@gt/contracts";
import { emptyLog } from "@gt/practice";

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

/** A held shape is learned by its fingers, a run of notes by its steps: each has a choice of its own of what the notes say. */
export type LabelGroup = "chords" | "scales";

export const labelsIn = (settings: Settings, group: LabelGroup): LabelMode => (group === "chords" ? (settings.chordLabels ?? "finger") : settings.labels);

/** The labels where the notes may have no fingers to name: the degrees take their place. */
export const fingerless = (labels: LabelMode, fingered: boolean): LabelMode => (labels === "finger" && !fingered ? "degree" : labels);

/** What the choices of labels are called, wherever they are offered. */
export const LABEL_OPTIONS: readonly { value: LabelMode; label: string }[] = [
  { value: "degree", label: "Degrees" },
  { value: "note", label: "Notes" },
  { value: "finger", label: "Fingers" },
  { value: "none", label: "None" },
];
