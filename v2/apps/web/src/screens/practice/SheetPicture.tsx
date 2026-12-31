import type { CSSProperties, ReactNode } from "react";
import { useReducedMotion } from "../../neck";

/** The first verse of the chord sheet that comes with the app, in short lines: each chord with the words sung on it. */
const LINES: readonly { readonly before: string; readonly chords: readonly (readonly [string, string])[] }[] = [
  { before: "There is a ", chords: [["Am", "house down"]] },
  { before: "", chords: [["C", "in New "], ["D", "Orleans"], ["F", ""]] },
  { before: "They ", chords: [["Am", "call the "], ["C", "Rising "], ["E", "Sun"]] },
  { before: "And it's been the ", chords: [["Am", "ruin"]] },
  { before: "of a ", chords: [["C", "many poor "], ["D", "boy"], ["F", ""]] },
  { before: "And ", chords: [["Am", "me, oh "], ["E", "God, for "], ["Am", "one"]] },
];
/** The number of the first chord of each line, counted through the verse. */
const FIRST = LINES.map((_, i) => LINES.slice(0, i).reduce((n, line) => n + line.chords.length, 0));
/** The verse is there three times, so that there are lines over and under the one that is sung, and no end is seen. */
const ROUNDS = [0, 1, 2] as const;

/**
 * What a song with chords and words looks like: it rolls up line by line, and the chord to play now is yellow. It goes
 * round without a sound, one chord a second. Standing still, it shows the first chord. The times are in practice.css.
 */
export function SheetPicture(): ReactNode {
  const still = useReducedMotion();
  return (
    <div className="sheet-picture" data-still={still ? "" : undefined} aria-hidden="true">
      <div className="sheet-roll">
        {ROUNDS.map((round) =>
          LINES.map(({ before, chords }, i) => (
            <p key={`${String(round)}.${String(i)}`} className="sheet-line">
              {before}
              {chords.map(([chord, words], k) => (
                <span key={k} className="sheet-at">
                  <b className="sheet-chord" data-first={(FIRST[i] ?? 0) + k === 0 ? "" : undefined} style={{ "--sheet-at": (FIRST[i] ?? 0) + k } as CSSProperties}>
                    {chord}
                  </b>
                  {/* A chord without words keeps the height of a line of them under it. */}
                  {words === "" ? "\u00a0" : words}
                </span>
              ))}
            </p>
          )),
        )}
      </div>
    </div>
  );
}
