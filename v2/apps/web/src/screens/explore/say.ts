import type { ExploreState } from "../../session";
import { designerWords } from "./words";

/** What Explore says aloud after a move, in one place so that the words are the same wherever they are said. */

/** The frets now in view. */
export function rangeWords(lo: number, hi: number, last: number): string {
  if (lo <= 0) return `Open strings and frets 1 to ${hi}`;
  return hi >= last ? `Frets ${lo} to ${hi}, last fret` : `Frets ${lo} to ${hi}`;
}

/** The end of the neck a push ran into. */
export function endWords(end: "high" | "low"): string {
  return end === "high" ? "Last fret" : "Open strings";
}

/** Where a stepper has gone: its name and which of how many. */
export function placeWords(name: string, index: number, count: number): string {
  return `${name}, ${index} of ${count}`;
}

/** The next position is asked for and does not fit on the neck. */
export function noNextWords(word: string): string {
  return `There is no next ${word} up the neck`;
}

/** How many degrees of the formula are shown. */
export function degreeWords(shown: number, total: number): string {
  if (shown <= 0) return "No degrees shown";
  return shown >= total ? `All ${total} degrees shown` : `${shown} of ${total} degrees shown`;
}

/** What the chord builder says, as one line: the heading, then what else there is. */
export function designerSay({ headline, detail }: { headline: string; detail: string | null }): string {
  return detail === null ? headline : `${headline}. ${detail}`;
}

/** Words for the region, and whether they are shown as well as spoken. */
export interface Words {
  text: string;
  seen: boolean;
}

/**
 * What the screen says while nothing has just been pressed: a refusal, what the
 * chord builder has made, or that some degrees are off. Words that are on the
 * page already (the builder's heading) are only spoken.
 */
export function standingWords({
  message,
  intervals,
  type,
  designer,
  detail,
  hiddenDegrees,
  nextPosition,
}: Pick<ExploreState, "message" | "intervals" | "type" | "designer" | "detail" | "hiddenDegrees"> & Partial<Pick<ExploreState, "nextPosition">>): Words {
  // A wrong interval filter is said by its own field.
  if (message !== null && message !== intervals.error) return { text: message, seen: true };
  if (type === "chord" && designer.active) return { text: designerSay(designerWords(designer)), seen: false };
  if (nextPosition?.none === true) return { text: noNextWords(nextPosition.word), seen: true };
  if (type !== "intervals") {
    const degrees = degreesNow({ detail, hiddenDegrees });
    if (degrees.seen) return degrees;
  }
  return { text: "", seen: false };
}

/** Spoken only: what a step or a move of the frets says, for the region. */
export const heard = (text: string): Words => ({ text, seen: false });

/** The degrees shown, as it is now; seen too while some are off. */
export function degreesNow({ detail, hiddenDegrees }: Pick<ExploreState, "detail" | "hiddenDegrees">): Words {
  const total = detail.degrees.length;
  const shown = detail.degrees.filter((d) => !hiddenDegrees.includes(d)).length;
  return { text: degreeWords(shown, total), seen: shown < total };
}
