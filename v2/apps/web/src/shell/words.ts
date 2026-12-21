import type { ContextVM, LabelMode } from "@gt/contracts";
import type { Screen } from "../session";

/** The four destinations, in the order of the navigation. */
export const PLACES: readonly { screen: Screen; name: string }[] = [];

/** What a label mode is called. */
export const LABEL_WORDS: Readonly<Record<LabelMode, string>> = { degree: "", note: "", finger: "", none: "" };

/** The text of the browser tab: the open song, then the screen, then the app. */
export function pageTitle(_screen: Screen, _song: string | null): string {
  return "";
}

/** The capo in words: "No capo", "Capo 2". */
export function capoWords(_fret: number): string {
  return "";
}

/** The tuning with its capo: "Drop D, capo 2". */
export function tuningWords(_vm: Pick<ContextVM, "tuningLabel" | "capo">): string {
  return "";
}

/** The sound delay with its sign: "+80 ms", "0 ms". */
export function delayWords(_ms: number): string {
  return "";
}

/** What an import of a saved profile will replace, to put before the question. */
export function replaceWords(_fileName: string): string {
  return "";
}
