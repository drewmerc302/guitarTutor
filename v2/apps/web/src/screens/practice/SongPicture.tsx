import type { ReactNode } from "react";
import { useReducedMotion } from "../../neck";

/** The strings of the tab and of the neck, from the thinnest down, in the picture\u0027s own units. */
const tabY = (string: number): number => 34 + (string - 1) * 13;
const neckY = (string: number): number => 142 + (string - 1) * 22;
/** The middle of a fret; the piece of the neck is frets 8 to 14. */
const fretX = (fret: number): number => 14 + (fret - 7.5) * 76;
/** The dots a player finds their way by: one at the ninth fret, two at the twelfth. Between strings, clear of the notes. */
const INLAYS = [
  { fret: 3, at: [3.5] },
  { fret: 5, at: [3.5] },
  { fret: 7, at: [3.5] },
  { fret: 9, at: [3.5] },
  { fret: 12, at: [2.5, 4.5] },
  { fret: 15, at: [3.5] },
  { fret: 17, at: [3.5] },
  { fret: 19, at: [3.5] },
] as const;
/** The strings and the frets go on past both sides of the picture: where it is lower than it is wide, more of the neck shows and nothing is cut off. */
const LEFT = -480;
const RIGHT = 1040;
const WIRES = Array.from({ length: 20 }, (_, i) => i + 1);
const STRINGS = [1, 2, 3, 4, 5, 6] as const;

/** One round lasts six seconds, and the tab moves this far in it. */
const ROUND = 420;
const NOW = 150;
/** The notes of the round: when each starts, in seconds, its string and its fret. */
const NOTES = [
  { at: 0.6, string: 2, fret: 10 },
  { at: 1.5, string: 2, fret: 12 },
  { at: 3.9, string: 2, fret: 10 },
  { at: 4.7, string: 3, fret: 11 },
  { at: 5.3, string: 3, fret: 9 },
] as const;
const tabX = (at: number): number => NOW + (at * ROUND) / 6;

/** Notes of the major pentatonic scale of A: string, fret, degree. Not all of them, so that the dots of the neck show. */
const SCALE: readonly (readonly [number, number, string])[] = [
  [1, 9, "3"], [1, 12, "5"], [2, 10, "1"], [3, 11, "6"],
];

function Round({ from }: { readonly from: number }): ReactNode {
  return (
    <g transform={`translate(${String(from)} 0)`}>
      <line className="song-bar" x1={NOW + 15} x2={NOW + 15} y1={tabY(1)} y2={tabY(6)} />
      {NOTES.map(({ at, string, fret }) => (
        <text key={at} x={tabX(at)} y={tabY(string) + 6}>
          {fret}
        </text>
      ))}
      {/* The bend: up a whole step, held, and let down again. */}
      <path d={`M${String(tabX(1.5) + 13)} ${String(tabY(2))}q9 0 9 -9V25`} />
      <path className="song-tip" d={`M${String(tabX(1.5) + 17)} 26l5 -9l5 9Z`} />
      <path strokeDasharray="4 3" d={`M${String(tabX(1.5) + 28)} 20H${String(tabX(3.4))}V32`} />
      <text className="song-full" x={tabX(1.5) + 6} y={13}>
        FULL
      </text>
      <line x1={tabX(4.7) + 14} x2={tabX(5.3) - 9} y1={tabY(3) - 4} y2={tabY(3) + 4} />
    </g>
  );
}

function Playing({ part, string, fret, finger }: { readonly part: string; readonly string: number; readonly fret: number; readonly finger: number }): ReactNode {
  return (
    <g className="song-now" data-note={part} data-finger={finger}>
      <circle cx={fretX(fret)} cy={neckY(string)} r={14} />
      <text x={fretX(fret)} y={neckY(string) + 6}>
        {finger}
      </text>
    </g>
  );
}

/**
 * What playing along looks like: a tab that slides past the yellow line, and the neck under it with each note as it
 * sounds: a string that is bent a whole step and let down again, and a slide. It goes round without a sound. Standing
 * still, it shows the string at the top of its bend.
 */
export function SongPicture(): ReactNode {
  const still = useReducedMotion();
  return (
    <svg className="song-picture" viewBox="0 0 560 287" preserveAspectRatio="xMidYMid slice" data-still={still ? "" : undefined} aria-hidden="true" focusable="false">
      <g className="song-tab">
        {STRINGS.map((s) => (
          <line key={s} className="song-line" x1={LEFT} x2={RIGHT} y1={tabY(s)} y2={tabY(s)} />
        ))}
        <rect className="song-here" x={NOW - 12} y={14} width={24} height={102} />
        <g className="song-roll">
          {[-2, -1, 0, 1, 2, 3].map((n) => n * ROUND).map((from) => (
            <Round key={from} from={from} />
          ))}
        </g>
      </g>
      <line className="song-edge" x1={LEFT} x2={RIGHT} y1={122} y2={122} />
      {WIRES.map((f) => (
        <line key={f} className="song-fret" x1={fretX(f) + 38} x2={fretX(f) + 38} y1={neckY(1) - 8} y2={neckY(6) + 8} />
      ))}
      {INLAYS.map(({ fret, at }) => (
        <g key={fret} className="song-inlay">
          {at.map((s) => (
            <circle key={s} cx={fretX(fret)} cy={neckY(s)} r={7} />
          ))}
          <text x={fretX(fret)} y={neckY(6) + 27}>
            {fret}
          </text>
        </g>
      ))}
      {STRINGS.filter((s) => s !== 2).map((s) => (
        <line key={s} className="song-string" x1={LEFT} x2={RIGHT} y1={neckY(s)} y2={neckY(s)} strokeWidth={1 + s * 0.3} />
      ))}
      <line className="song-string" x1={LEFT} x2={14} y1={neckY(2)} y2={neckY(2)} strokeWidth={1.6} />
      <line className="song-string" x1={546} x2={RIGHT} y1={neckY(2)} y2={neckY(2)} strokeWidth={1.6} />
      <line className="song-string" data-bend="near" x1={14} x2={fretX(12)} y1={neckY(2)} y2={neckY(2)} strokeWidth={1.6} />
      <line className="song-string" data-bend="far" x1={fretX(12)} x2={546} y1={neckY(2)} y2={neckY(2)} strokeWidth={1.6} />
      {SCALE.map(([string, fret, degree]) => (
        <g key={`${String(string)}.${String(fret)}`} className="song-dot" data-root={degree === "1" ? "" : undefined}>
          <circle cx={fretX(fret)} cy={neckY(string)} r={9} />
          <text x={fretX(fret)} y={neckY(string) + 4.5}>
            {degree}
          </text>
        </g>
      ))}
      <Playing part="first" string={2} fret={10} finger={2} />
      <Playing part="bend" string={2} fret={12} finger={3} />
      <Playing part="slide" string={3} fret={11} finger={3} />
      <text className="song-word" x={fretX(13)} y={neckY(2) + 2}>
        FULL
      </text>
    </svg>
  );
}

