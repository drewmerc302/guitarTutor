import type { ReactNode } from "react";
import type { Topic } from "../../session";

/** A dot on a small neck: its string and fret, whether it is the root, and what stands in it. */
interface Dot {
  at: readonly [string: number, fret: number];
  root?: boolean;
  text?: string;
  /** A finger on a chord shape and not a note of a scale. */
  finger?: boolean;
}

const WIDE = 220;
const HIGH = 96;

/** A piece of the neck, `frets` wide from fret `lo` on, the thinnest string on top as everywhere in the app; `shade` is a range of frets and of strings. */
function SmallNeck({ lo, frets, dots, shade }: { readonly lo: number; readonly frets: number; readonly dots: readonly Dot[]; readonly shade?: readonly [from: number, to: number, top: number, bottom: number] }): ReactNode {
  const x = (fret: number): number => 8 + ((fret - lo + 1) * (WIDE - 16)) / frets;
  const y = (string: number): number => 10 + ((string - 1) * (HIGH - 20)) / 5;
  return (
    <>
      {shade === undefined ? null : <rect className="hub-shade" x={x(shade[0] - 1)} y={y(shade[2]) - 8} width={x(shade[1]) - x(shade[0] - 1)} height={y(shade[3]) - y(shade[2]) + 16} />}
      {[1, 2, 3, 4, 5, 6].map((s) => (
        <line key={s} className="hub-line" x1={8} x2={WIDE - 8} y1={y(s)} y2={y(s)} strokeWidth={0.8 + s * 0.25} />
      ))}
      {Array.from({ length: frets + 1 }, (_, i) => (
        <line key={i} className="hub-line" x1={x(lo - 1 + i)} x2={x(lo - 1 + i)} y1={10} y2={HIGH - 10} strokeWidth={lo - 1 + i === 0 ? 6 : 2} />
      ))}
      {dots.map(({ at: [string, fret], root = false, text, finger = false }) => (
        <g key={`${String(string)}.${String(fret)}`} className="hub-dot" data-root={root ? "" : undefined} data-finger={finger ? "" : undefined}>
          <circle cx={(x(fret) + x(fret - 1)) / 2} cy={y(string)} r={8} />
          {text === undefined ? null : (
            <text x={(x(fret) + x(fret - 1)) / 2} y={y(string) + 4} textAnchor="middle" fontSize={11}>
              {text}
            </text>
          )}
        </g>
      ))}
    </>
  );
}

const dot = (string: number, fret: number, text?: string): Dot => ({ at: [string, fret], root: text === "1", ...(text === undefined ? {} : { text }) });
const root = (string: number, fret: number): Dot => ({ at: [string, fret], root: true });

const KEYS = ["C", "F", "Bb", "Eb", "Ab", "Db", "Gb", "B", "E", "A", "D", "G"] as const;

/** A large word of a picture, in a box where it has one. */
function Word({ x, y, size = 22, box, now = false, children }: { readonly x: number; readonly y: number; readonly size?: number; readonly box?: number; readonly now?: boolean; readonly children: string }): ReactNode {
  return (
    <>
      {box === undefined ? null : <rect className="hub-box" data-now={now ? "" : undefined} x={x - 9} y={y - 28} width={box} height={38} />}
      <text className="hub-word" x={x} y={y} fontSize={size}>
        {children}
      </text>
    </>
  );
}

const PICTURES: Readonly<Record<Topic, ReactNode>> = {
  scales: (
    <SmallNeck
      lo={4}
      frets={6}
      shade={[5, 8, 1, 6]}
      dots={[root(1, 5), dot(1, 8), dot(2, 5), dot(2, 8), dot(3, 5), dot(3, 7), dot(4, 5), root(4, 7), dot(5, 5), dot(5, 7), root(6, 5), dot(6, 8)]}
    />
  ),
  arpeggios: <SmallNeck lo={4} frets={6} dots={[dot(1, 5, "1"), dot(1, 8, "b3"), dot(2, 5, "5"), dot(3, 5, "b3"), dot(4, 7, "1"), dot(5, 7, "5"), dot(6, 5, "1"), dot(6, 8, "b3")]} />,
  triads: <SmallNeck lo={2} frets={11} shade={[2, 12, 1, 3]} dots={[root(1, 3), dot(2, 3), dot(3, 4), dot(1, 7), root(2, 8), dot(3, 7), dot(1, 10), dot(2, 12), root(3, 12)]} />,
  chords: (
    <SmallNeck
      lo={1}
      frets={5}
      dots={[
        { at: [2, 1], text: "1", finger: true },
        { at: [4, 2], text: "2", finger: true },
        { at: [5, 3], text: "3", finger: true },
      ]}
    />
  ),
  intervals: <SmallNeck lo={4} frets={6} dots={[dot(6, 5, "1"), dot(6, 8, "b3"), dot(5, 5, "4"), dot(5, 7, "5"), dot(4, 5, "b7"), dot(4, 7, "1")]} />,
  progressions: (
    <>
      <Word x={15} y={58} size={25} box={46} now>
        Am
      </Word>
      <Word x={67} y={58} size={25} box={46}>
        Am
      </Word>
      <Word x={119} y={58} size={25} box={48}>
        Dm
      </Word>
      <Word x={173} y={58} size={25} box={47}>
        Em
      </Word>
    </>
  ),
  songs: (
    <>
      <Word x={8} y={24}>
        G
      </Word>
      <Word x={96} y={24}>
        Em
      </Word>
      <rect className="hub-text" x={8} y={32} width={190} height={7} />
      <Word x={8} y={70}>
        C
      </Word>
      <Word x={122} y={70}>
        D
      </Word>
      <rect className="hub-text" x={8} y={78} width={160} height={7} />
    </>
  ),
  metronome: [1, 2, 3, 4].map((beat) => (
    <g key={beat} className="hub-beat" data-first={beat === 1 ? "" : undefined}>
      <rect x={beat * 52 - 42} y={beat === 1 ? 14 : 38} width={42} height={beat === 1 ? 68 : 44} />
      <text x={beat * 52 - 21} y={69} fontSize={24} textAnchor="middle">
        {beat}
      </text>
    </g>
  )),
  keys: KEYS.map((key, i) => (
    <Word key={key} x={14 + (i % 6) * 35} y={38 + Math.floor(i / 6) * 42} size={21} {...(i === 0 ? { box: 29, now: true } : {})}>
      {key}
    </Word>
  )),
};

/** What a page of Practice looks like, in small: a picture and nothing to read. */
export function HubPicture({ topic }: { readonly topic: Topic }): ReactNode {
  return (
    <svg className="hub-picture" viewBox={`0 0 ${String(WIDE)} ${String(HIGH)}`} aria-hidden="true" focusable="false">
      {PICTURES[topic]}
    </svg>
  );
}
