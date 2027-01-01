import type { ReactNode } from "react";
import { color, markerInk } from "../../design";
import type { BasicsPage, PracticePlace, Topic } from "../../session";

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
        <g key={`${String(string)}.${String(fret)}`} className="hub-dot" data-root={root ? "" : undefined} data-finger={finger ? text : undefined}>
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

/** What has a card: a drill, or a page where something is played. */
export type HubThing = Topic | PracticePlace;

const PICTURES: Readonly<Partial<Record<HubThing, ReactNode>>> = {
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
  // The chord of now, and the note to land on for the next one.
  jam: (
    <>
      <Word x={40} y={60} size={34} box={62} now>
        Am
      </Word>
      <path className="hub-line" d="M104 48 H130 M122 40 L131 48 L122 56" fill="none" strokeWidth={3} />
      <circle className="hub-landing" cx={164} cy={48} r={24} />
      <text className="hub-word" x={164} y={59} fontSize={32} textAnchor="middle">
        F
      </text>
    </>
  ),
  // Three notes of a tab, the first one bent.
  licks: (
    <>
      {[18, 38, 58, 78].map((y) => (
        <line key={y} className="hub-line" x1={8} x2={WIDE - 8} y1={y} y2={y} strokeWidth={1.4} />
      ))}
      {([[40, 58, "7"], [104, 38, "5"], [150, 38, "8"], [194, 58, "5"]] as const).map(([x, y, fret]) => (
        <g key={x}>
          <rect className="hub-clear" x={x - 11} y={y - 10} width={22} height={20} />
          <text className="hub-word" x={x} y={y + 9} fontSize={26} textAnchor="middle">
            {fret}
          </text>
        </g>
      ))}
      <path className="hub-line" d="M54 58 Q74 58 74 16 M66 25 L74 13 L82 25" fill="none" strokeWidth={3} />
      <path className="hub-line" d="M108 20 Q127 6 146 20" fill="none" strokeWidth={2.5} />
    </>
  ),
  technique: (
    <SmallNeck
      lo={4}
      frets={6}
      dots={([[4, 5, "1"], [4, 6, "2"], [4, 7, "3"], [4, 8, "4"], [3, 5, "1"], [3, 6, "2"], [3, 7, "3"], [3, 8, "4"]] as const).map(([string, fret, text]) => ({ at: [string, fret], text, finger: true }))}
    />
  ),
  // A wooden metronome with its arm to one side, and the drums that can play instead of the click.
  metronome: (
    <>
      <path className="hub-box" d="M36 8 H62 L82 90 H16 Z" strokeLinejoin="round" />
      <path className="hub-line" d="M20 72 H78" strokeWidth={2.5} />
      <g transform="rotate(24 49 72)">
        <path className="hub-line" d="M49 72 V4" strokeWidth={3.5} />
        <path className="hub-box" data-now="" d="M40 20 H58 L55 35 H43 Z" strokeLinejoin="round" />
      </g>
      <path className="hub-line" d="M122 20 V60 M122 72 L112 90 M122 72 L132 90 M206 18 V50 M194 84 V91 M216 84 V91 M150 44 V30 M176 44 V30" fill="none" strokeWidth={2.5} />
      <ellipse className="hub-box" cx={122} cy={18} rx={17} ry={4} transform="rotate(-10 122 18)" />
      <ellipse className="hub-box" cx={202} cy={16} rx={16} ry={4} transform="rotate(10 202 16)" />
      <rect className="hub-box" x={190} y={50} width={28} height={34} rx={3} />
      <rect className="hub-box" x={108} y={56} width={30} height={15} rx={3} />
      <circle className="hub-box" cx={163} cy={65} r={25} />
      <circle className="hub-box" cx={163} cy={65} r={17} />
      <rect className="hub-box" x={138} y={20} width={23} height={19} rx={3} transform="rotate(-6 149 29)" />
      <rect className="hub-box" x={165} y={20} width={23} height={19} rx={3} transform="rotate(6 177 29)" />
    </>
  ),
  keys: KEYS.map((key, i) => (
    <Word key={key} x={14 + (i % 6) * 35} y={38 + Math.floor(i / 6) * 42} size={21} {...(i === 0 ? { box: 29, now: true } : {})}>
      {key}
    </Word>
  )),
};

/** What a page of Practice looks like, in small: a picture and nothing to read. */
export function HubPicture({ topic }: { readonly topic: HubThing }): ReactNode {
  return (
    <svg className="hub-picture" viewBox={`0 0 ${String(WIDE)} ${String(HIGH)}`} aria-hidden="true" focusable="false">
      {PICTURES[topic]}
    </svg>
  );
}

const LOW = { wide: 98, high: 76 };
const FINGERS = [1, 2, 3, 4] as const;

/** A finger on a small neck, in its color. */
const finger = (n: number, x: number, y: number, r: number): ReactNode => <circle key={`${String(x)}.${String(y)}`} className="hub-finger" cx={x} cy={y} r={r} fill={color[markerInk(`finger:${FINGERS[n - 1] ?? 1}`).fill]} />;
const line = (x1: number, y1: number, x2: number, y2: number, width = 1): ReactNode => <line key={`${String(x1)}.${String(y1)}.${String(x2)}.${String(y2)}`} className="hub-line" x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={width} />;

/** The places of the C chord and of the pentatonic box: string from the left or the top, fret, finger. */
const OPEN_C = [[1, 3, 3], [2, 2, 2], [4, 1, 1]] as const;
const BOX = [[0, 1], [0, 4], [1, 1], [1, 4], [2, 1], [2, 3], [3, 1], [3, 3], [4, 1], [4, 3], [5, 1], [5, 4]] as const;

const LOW_PICTURES: Readonly<Record<BasicsPage, ReactNode>> = {
  "first-chords": (
    <>
      {[0, 1, 2, 3, 4, 5].map((s) => line(19 + s * 12, 6, 19 + s * 12, 72))}
      {[0, 1, 2, 3, 4].map((f) => line(19, 6 + f * 16.5, 79, 6 + f * 16.5, f === 0 ? 4 : 1))}
      {OPEN_C.map(([s, f, n]) => finger(n, 19 + s * 12, 6 + (f - 0.5) * 16.5, 6))}
    </>
  ),
  "first-scales": (
    <>
      {[0, 1, 2, 3, 4, 5].map((s) => line(3, 8 + s * 12, 95, 8 + s * 12, 0.8 + s * 0.15))}
      {[0, 1, 2, 3, 4].map((f) => line(3 + f * 23, 8, 3 + f * 23, 68, 1.6))}
      {BOX.map(([s, n]) => finger(n, 3 + (n - 0.5) * 23, 8 + s * 12, 5))}
    </>
  ),
  "how-to-practice": ["Chords", "Scale", "Song"].map((what, i) => (
    <g key={what}>
      <rect className="hub-box" data-now={i === 0 ? "" : undefined} x={2 + i * 32} y={18} width={30} height={40} />
      <text className="hub-word" x={17 + i * 32} y={36} fontSize={15} textAnchor="middle">
        5
      </text>
      <text className="hub-word" x={17 + i * 32} y={51} fontSize={8} textAnchor="middle">
        {what}
      </text>
    </g>
  )),
  "first-songs": (
    <>
      {["G", "C", "D"].map((chord, i) => (
        <g key={chord}>
          <rect className="hub-box" data-now={i === 0 ? "" : undefined} x={4 + i * 32} y={10} width={26} height={26} />
          <text className="hub-word" x={17 + i * 32} y={30} fontSize={18} textAnchor="middle">
            {chord}
          </text>
        </g>
      ))}
      {line(4, 50, 94, 50, 3)}
      {line(4, 64, 66, 64, 3)}
    </>
  ),
};

/** What a page for who has just begun looks like, in small. */
export function BasicsPicture({ page }: { readonly page: BasicsPage }): ReactNode {
  return (
    <svg className="hub-low-picture" viewBox={`0 0 ${String(LOW.wide)} ${String(LOW.high)}`} aria-hidden="true" focusable="false">
      {LOW_PICTURES[page]}
    </svg>
  );
}
