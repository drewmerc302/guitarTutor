import type { LabelMode } from "@gt/contracts";
import type { Screen } from "../session";

/** The two destinations: the drills, and the songs with the player they open in. */
export const PLACES: readonly { screen: Screen; name: string }[] = [
  { screen: "practice", name: "Practice" },
  { screen: "library", name: "Songs" },
];

export const APP_NAME = "Guitar Tutor";

/** What a label mode is called. */
export const LABEL_WORDS: Readonly<Record<LabelMode, string>> = { degree: "Degrees", note: "Note names", finger: "Fingers", none: "No labels" };

/** Every screen, in the order the key list names them. */
export const SCREENS: readonly Screen[] = ["practice", "play", "library"];

const SCREEN_NAMES: Readonly<Record<Screen, string>> = { practice: "Practice", play: "Play along", library: "Songs" };

/** The name of a screen. */
export const placeName = (screen: Screen): string => SCREEN_NAMES[screen];

/** The destination a page belongs to: the player and the song sheets to Songs, what was saved while practicing to Practice. */
export function placeOf(screen: Screen, page: string | undefined): Screen {
  if (page === "saved") return "practice";
  return screen === "play" || page === "practice/songs" ? "library" : screen;
}

/** The text of the browser tab: the open song, then the screen, then the app. */
export function pageTitle(screen: Screen, song: string | null): string {
  return [song, placeName(screen), APP_NAME].filter((part) => part !== null && part !== "").join(" | ");
}

/** The capo in words: "No capo", "Capo 2". */
export const capoWords = (fret: number): string => (fret === 0 ? "No capo" : `Capo ${String(fret)}`);

/** The sound delay with its sign: "+80 ms", "0 ms". */
export function delayWords(ms: number): string {
  const whole = Math.round(ms);
  return `${whole > 0 ? "+" : whole < 0 ? "\u2212" : ""}${String(Math.abs(whole))} ms`;
}

/** What an import of a saved profile will replace, to put after the file's name. */
export const replaceWords = (): string => "will replace your settings, practice log, best tempos and saved views. Your songs stay as they are. This cannot be undone.";

/** The count of a measurement, said after each tap: "3 taps, 5 to go". */
export function tapWords(taps: number, needed: number): string {
  const count = `${String(taps)} ${taps === 1 ? "tap" : "taps"}`;
  return needed > 0 ? `${count}, ${String(needed)} to go` : `${count}. That is enough.`;
}

/** What a string was tuned to, for a screen reader: "String 6 is now F". The octave is left off. */
export const stringWords = (string: number, note: string): string => `String ${String(string)} is now ${note.replace(/-?\d+$/, "")}`;
