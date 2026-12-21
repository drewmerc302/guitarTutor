/** What Explore says aloud after a move, in one place so that the words are the same wherever they are said. */

/** The frets now in view. */
export function rangeWords(_lo: number, _hi: number, _last: number): string {
  return "";
}

/** The end of the neck a push ran into. */
export function endWords(_end: "high" | "low"): string {
  return "";
}

/** Where a stepper has gone: its name and which of how many. */
export function placeWords(_name: string, _index: number, _count: number): string {
  return "";
}

/** How many degrees of the formula are shown. */
export function degreeWords(_shown: number, _total: number): string {
  return "";
}

/** What the chord builder says, as one line. */
export function designerSay(_words: { headline: string; detail: string | null }): string {
  return "";
}
