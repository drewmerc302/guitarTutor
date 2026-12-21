import type { ContextVM, LabelMode } from "@gt/contracts";
import type { Screen } from "../session";

/** The four destinations, in the order of the navigation. */
export const PLACES: readonly { screen: Screen; name: string }[] = [
  { screen: "play", name: "Play" },
  { screen: "explore", name: "Explore" },
  { screen: "practice", name: "Practice" },
  { screen: "library", name: "Library" },
];

export const APP_NAME = "Guitar Tutor";

/** What a label mode is called. */
export const LABEL_WORDS: Readonly<Record<LabelMode, string>> = { degree: "Degrees", note: "Note names", finger: "Fingers", none: "No labels" };

/** The name of a screen. */
export const placeName = (screen: Screen): string => PLACES.find((p) => p.screen === screen)?.name ?? screen;

/** The text of the browser tab: the open song, then the screen, then the app. */
export function pageTitle(screen: Screen, song: string | null): string {
  return [song, placeName(screen), APP_NAME].filter((part) => part !== null && part !== "").join(" | ");
}

/** The capo in words: "No capo", "Capo 2". */
export const capoWords = (fret: number): string => (fret === 0 ? "No capo" : `Capo ${String(fret)}`);

/** The tuning with its capo: "Drop D, capo 2". */
export const tuningWords = ({ tuningLabel, capo }: Pick<ContextVM, "tuningLabel" | "capo">): string => (capo === 0 ? tuningLabel : `${tuningLabel}, capo ${String(capo)}`);

/** The sound delay with its sign: "+80 ms", "0 ms". */
export function delayWords(ms: number): string {
  const whole = Math.round(ms);
  return `${whole > 0 ? "+" : whole < 0 ? "\u2212" : ""}${String(Math.abs(whole))} ms`;
}

/** What an import of a saved profile will replace, to put after the file's name. */
export const replaceWords = (): string => "will replace your settings, practice log, best tempos and saved lenses. Your songs stay as they are. This cannot be undone.";

/** The count of a measurement, said after each tap: "3 taps, 5 to go". */
export function tapWords(taps: number, needed: number): string {
  const count = `${String(taps)} ${taps === 1 ? "tap" : "taps"}`;
  return needed > 0 ? `${count}, ${String(needed)} to go` : `${count}. That is enough.`;
}

/** What a string was tuned to, for a screen reader: "String 6 is now F". The octave is left off. */
export const stringWords = (string: number, note: string): string => `String ${String(string)} is now ${note.replace(/-?\d+$/, "")}`;
