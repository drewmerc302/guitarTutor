import type { CopyHolds, Screen } from "../session";

/** A destination of the top bar: a screen, or the page of what was practiced, which is one of Practice's. */
export type Place = Screen | "progress";

/** The three destinations: the drills, the songs with the player they open in, and what was practiced. */
export const PLACES: readonly { place: Place; name: string }[] = [
  { place: "practice", name: "Practice" },
  { place: "library", name: "Songs" },
  { place: "progress", name: "Progress" },
];

export const APP_NAME = "Guitar Tutor";

/** Every screen, in the order the key list names them. */
export const SCREENS: readonly Screen[] = ["practice", "play", "library"];

const PLACE_NAMES: Readonly<Record<Place, string>> = { practice: "Practice", play: "Play along", library: "Songs", progress: "Progress" };

/** The name of a screen, or of Progress. */
export const placeName = (place: Place): string => PLACE_NAMES[place];

/** The destination a page belongs to: the player and the song sheets to Songs, what was saved while practicing to Practice. */
export function placeOf(screen: Screen, page: string | undefined): Place {
  if (page === "progress") return "progress";
  if (page === "saved") return "practice";
  return screen === "play" || page === "practice/songs" ? "library" : screen;
}

/** The text of the browser tab: the open song, then the place, then the app. */
export function pageTitle(place: Place, song: string | null): string {
  return [song, placeName(place), APP_NAME].filter((part) => part !== null && part !== "").join(" | ");
}

/** The capo in words: "No capo", "Capo 2". */
export const capoWords = (fret: number): string => (fret === 0 ? "No capo" : `Capo ${String(fret)}`);

/** The sound delay with its sign: "+80 ms", "0 ms". */
export function delayWords(ms: number): string {
  const whole = Math.round(ms);
  return `${whole > 0 ? "+" : whole < 0 ? "\u2212" : ""}${String(Math.abs(whole))} ms`;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

/** What a saved copy holds: "62 songs, 14 bookmarks and your settings". */
export function holdsWords(holds: CopyHolds): string {
  const parts = [
    ...(holds.songs > 0 ? [count(holds.songs, "song")] : []),
    ...(holds.bookmarks > 0 ? [count(holds.bookmarks, "bookmark")] : []),
    ...(holds.saved > 0 ? [count(holds.saved, "saved item")] : []),
    ...(holds.bestTempos > 0 ? [count(holds.bestTempos, "best tempo")] : []),
    ...(holds.sessions > 0 ? [count(holds.sessions, "practice session")] : []),
  ];
  return parts.length === 0 ? "your settings" : `${parts.join(", ")} and your settings`;
}

/** What is missing from a copy, as sentences to put after the rest; `""` when nothing is. */
export function missingWords({ withoutFile, unread }: Pick<CopyHolds, "withoutFile" | "unread">): string {
  return [
    ...(withoutFile > 0 ? [` The file of ${count(withoutFile, "song")} could not be read and is not in it.`] : []),
    ...(unread > 0 ? [` ${count(unread, "item")} in it could not be read and ${unread === 1 ? "is" : "are"} left out.`] : []),
  ].join("");
}

/** What a copy holds and what loading it does, to put after the file's name. `null` is a copy from before there were songs in one. */
export function replaceWords(holds: CopyHolds | null): string {
  const rest = "What only this device has stays. This cannot be undone.";
  return holds === null
    ? `is an older copy, without songs. It will replace your settings, practice log and best tempos. ${rest}`
    : `was saved on ${holds.savedOn}. It has ${holdsWords(holds)}.${missingWords(holds)} They will replace yours. ${rest}`;
}

/** The count of a measurement, said after each tap: "3 taps, 5 to go". */
export function tapWords(taps: number, needed: number): string {
  const count = `${String(taps)} ${taps === 1 ? "tap" : "taps"}`;
  return needed > 0 ? `${count}, ${String(needed)} to go` : `${count}. That is enough.`;
}

/** What a string was tuned to, for a screen reader: "String 6 is now F". The octave is left off. */
export const stringWords = (string: number, note: string): string => `String ${String(string)} is now ${note.replace(/-?\d+$/, "")}`;
