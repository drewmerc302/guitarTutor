import type { RibbonBar, RibbonGlyph } from "@gt/contracts";
import { Fragment, memo, useMemo, type ReactNode } from "react";
import { color, rule } from "../design";
import { BAR_ROW, BEND_TOP, LEAD, lineY, MARK_ROW, numberSide, ribbonHeight, spanRowY } from "./ribbonLayout";
import { round, Wood } from "./type";
import { noteWords } from "./words";

/** Size of a fret number, and the width of one of its characters. */
const NUMBER_PX = 22;
const CHAR = 10;
/** Half the width of the paper cleared round a fret number. */
const halfWidth = (text: string): number => (CHAR * text.length) / 2 + 3;
/** From a fret number to the arrow of its bend, and between the arrows of a double stop. */
const BEND_REACH = 19;
const BEND_APART = 10;

const at = (string: number, x: number): string => `${string}@${x.toFixed(6)}`;

/** A bend or release with the pixels its arrow is moved to the right, and whether its amount is printed. */
interface BendPlace {
  x: number;
  amount: boolean;
}

/**
 * Where the arrow of every bend goes. Bends that start together stand side by
 * side, and print their amount once when it is the same.
 */
function bendPlaces(glyphs: readonly RibbonGlyph[], wide: number): Map<RibbonGlyph, BendPlace> {
  const out = new Map<RibbonGlyph, BendPlace>();
  let before: { glyph: RibbonGlyph; x: number } | undefined;
  for (const glyph of glyphs) {
    if (glyph.kind !== "bend") continue;
    const together = before !== undefined && Math.abs(before.glyph.x - glyph.x) < 1e-6 ? before : undefined;
    const same = together !== undefined && together.glyph.text === glyph.text;
    const x = together === undefined ? glyph.x * wide + BEND_REACH : together.x + (same ? BEND_APART : 14 + CHAR * (glyph.text ?? "").length);
    out.set(glyph, { x, amount: !same });
    before = { glyph, x };
  }
  return out;
}

const HEAD = 6;
/** An arrow head at (x, y), pointing up or down. */
const head = (x: number, y: number, up: boolean): string => {
  const back = y + (up ? 10 : -10);
  return `${round(x)},${round(y)} ${round(x - HEAD)},${round(back)} ${round(x + HEAD)},${round(back)}`;
};

const line = { fill: "none", stroke: color.ink, strokeWidth: 2.5 } as const;

interface GlyphProps {
  glyph: RibbonGlyph;
  wide: number;
  lines: number;
  bend: BendPlace | undefined;
  /** For a release: where the arrow of the bend it lets down is. */
  held: number | undefined;
}

function Glyph({ glyph, wide, lines, bend, held }: GlyphProps): ReactNode {
  const x = round(glyph.x * wide);
  const x2 = round((glyph.x2 ?? glyph.x) * wide);
  const y = lineY(glyph.string ?? 1);
  switch (glyph.kind) {
    case "bend": {
      const to = bend?.x ?? x + BEND_REACH;
      return (
        <>
          <path d={`M${round(x + 10)},${y} Q${round(to)},${y} ${round(to)},${round(y - 9)} V${BEND_TOP + 8}`} {...line} />
          <polygon points={head(to, BEND_TOP, true)} fill={color.ink} />
          {glyph.text === undefined || bend?.amount === false ? null : (
            <Wood part="amount" x={to} y={MARK_ROW} px={18} weight={900}>
              {glyph.text.toUpperCase()}
            </Wood>
          )}
        </>
      );
    }
    case "release": {
      const from = held ?? x;
      const to = round(Math.max(x + 6, from + 14));
      const top = BEND_TOP + 1;
      return (
        <>
          <path d={`M${round(from)},${top} H${round(to - 6)} Q${to},${top} ${to},${top + 6} V${round(y - 14)}`} {...line} strokeWidth={2} strokeDasharray="4 3" />
          <polygon points={head(to, y - 5, false)} fill={color.ink} />
        </>
      );
    }
    case "vibrato": {
      const [from, to] = [x + 11, Math.max(x2 - 14, x + 31)];
      const waves = Math.max(2, Math.round((to - from) / 6));
      const step = round((to - from) / waves);
      const d = Array.from({ length: waves }, (_, i) => `q${round(step / 2)},${i % 2 === 0 ? -7 : 7} ${step},0`).join(" ");
      return <path d={`M${round(from)},${y - 11} ${d}`} {...line} />;
    }
    case "slur": {
      const mid = round((x + x2) / 2);
      return (
        <>
          <path d={`M${x + 6},${y - 11} Q${mid},${y - 24} ${x2 - 6},${y - 11}`} {...line} strokeWidth={2} />
          {glyph.text === undefined ? null : (
            <Wood x={mid} y={y - 18} px={16} weight={900} clear={2.5}>
              {glyph.text}
            </Wood>
          )}
        </>
      );
    }
    case "slide": {
      // Up to the number it arrives at; a quick one starts early, to keep a length that can be seen.
      const to = x2 - 13;
      const from = Math.min(x + 13, to - 16);
      const rise = glyph.text === "\\" ? -6 : 6;
      return <line x1={round(from)} y1={y + rise} x2={round(to)} y2={y - rise} {...line} strokeWidth={3} />;
    }
    case "palm-mute":
    case "let-ring": {
      const [text, long] = glyph.kind === "palm-mute" ? ["P.M.", 27] : ["let ring", 47];
      const row = spanRowY(lines);
      const [from, to] = [round(x - 6 + long + 5), round(x2 - 14)];
      return (
        <>
          <Wood x={x - 6} y={row} px={16} weight={700} anchor="start">
            {text}
          </Wood>
          {to - from < 8 ? null : <path d={`M${from},${row} H${to}`} {...line} strokeWidth={2} strokeDasharray="6 5" />}
          {to - from < 8 ? null : <path d={`M${to},${row - 6} V${row + 6}`} {...line} strokeWidth={2} />}
        </>
      );
    }
    case "harmonic":
      return <polygon points={`${x},${y - 20} ${x + 5},${y - 15} ${x},${y - 10} ${x - 5},${y - 15}`} fill={color.ink} />;
    case "dead":
      return <path d={`M${x - 7},${y - 7} L${x + 7},${y + 7} M${x - 7},${y + 7} L${x + 7},${y - 7}`} {...line} strokeWidth={4} />;
    case "ghost":
      return <path d={`M${x - 9},${y - 9} H${x - 13} V${y + 9} H${x - 9} M${x + 9},${y - 9} H${x + 13} V${y + 9} H${x + 9}`} {...line} strokeWidth={2} />;
    case "tap":
      return (
        <>
          <rect x={x - 10} y={MARK_ROW - 9} width={20} height={18} fill={color.ink} />
          <Wood x={x} y={MARK_ROW} px={16} fill={color.paper} weight={900}>
            T
          </Wood>
        </>
      );
  }
}

const barLineX = (x: number, wide: number): number => round(x * wide - LEAD);

/** These change how the number itself is printed. */
const ON_NUMBER: ReadonlySet<RibbonGlyph["kind"]> = new Set(["dead", "ghost"]);

export interface RibbonPageProps {
  lines: number;
  bars: readonly RibbonBar[];
  glyphs: readonly RibbonGlyph[];
  /** Pixels across the window. */
  wide: number;
  title: string;
  /** The first and last bar in sight, by `RibbonBar.index`; the others are hidden from a screen reader. Left out, all are in sight. */
  firstSeen?: number | undefined;
  lastSeen?: number | undefined;
  /** Pixels the bar numbers are moved down, to share the row of the marks over the notes (a trimmed tab, CX-05). */
  barLift?: number | undefined;
}

/**
 * The printed page: lines, bars, numbers and techniques. It is drawn once per
 * window and then only moved, so nothing here may depend on the playhead but
 * which bars are in sight. To a screen reader it is bars of notes, each named
 * with its techniques; the drawings of those are hidden from it.
 */
export const RibbonPage = memo(function RibbonPage({ lines, bars, glyphs, wide, title, firstSeen = -Infinity, lastSeen = Infinity, barLift = 0 }: RibbonPageProps) {
  const height = ribbonHeight(lines);
  const [top, bottom] = [lineY(1), lineY(lines)];
  const first = bars[0]?.x0 ?? 0;
  const last = bars[bars.length - 1]?.x1 ?? 1;
  const barLine = (x: number): number => barLineX(x, wide);
  // In the row it shares with the marks, a bar number steps to the other side of its bar line where a mark is (a trimmed tab).
  const side = (x0: number): "left" | "right" => (barLift === 0 ? "right" : (numberSide(x0, glyphs, wide, bars) ?? "right"));

  const printed = useMemo(() => {
    const names = noteWords(bars, glyphs);
    const marked = new Map<string, Set<RibbonGlyph["kind"]>>();
    for (const g of glyphs) {
      if (g.string === undefined || !ON_NUMBER.has(g.kind)) continue;
      const key = at(g.string, g.x);
      marked.set(key, (marked.get(key) ?? new Set()).add(g.kind));
    }
    return bars.map((bar) => (
      <Fragment key={bar.index}>
        <Wood part="bar-number" x={barLineX(bar.x0, wide) + (side(bar.x0) === "left" ? -7 : 7)} y={BAR_ROW + barLift} px={24} weight={900} anchor={side(bar.x0) === "left" ? "end" : "start"}>
          {bar.label}
        </Wood>
        {bar.columns.flatMap((column) =>
          column.frets.map((fret) => {
            const how = marked.get(at(fret.string, column.x));
            const [x, y] = [round(column.x * wide), lineY(fret.string)];
            // A ghost note's brackets and a dead note's cross are drawn by their glyphs.
            const text = how?.has("dead") === true ? "" : how?.has("ghost") === true ? fret.text.replace(/[()]/g, "") : fret.text;
            const half = halfWidth(text);
            return (
              <g key={fret.eventId} data-part="fret" data-string={fret.string} role="img" aria-label={names.get(fret)}>
                <rect x={round(x - half)} y={y - 9} width={round(2 * half)} height={18} fill={color.paper} />
                <Wood x={x} y={y} px={NUMBER_PX}>
                  {text}
                </Wood>
              </g>
            );
          }),
        )}
      </Fragment>
    ));
  }, [bars, glyphs, wide, barLift]);
  const drawn = useMemo(() => {
    const bends = bendPlaces(glyphs, wide);
    /** The arrow a release continues: that of the last bend on its string. */
    const heldAt = (release: RibbonGlyph): number | undefined => {
      let found: number | undefined;
      for (const g of glyphs) if (g.kind === "bend" && g.string === release.string && g.x <= release.x) found = bends.get(g)?.x;
      return found;
    };
    return glyphs.map((g, i) => (
      <g key={i} data-glyph={g.kind}>
        <Glyph glyph={g} wide={wide} lines={lines} bend={bends.get(g)} held={g.kind === "release" ? heldAt(g) : undefined} />
      </g>
    ));
  }, [glyphs, wide, lines]);

  return (
    <svg
      className="op-ribbon-print"
      xmlns="http://www.w3.org/2000/svg"
      role="group"
      aria-label={title}
      width={wide}
      height={height}
      viewBox={`0 0 ${wide} ${height}`}
    >
      {Array.from({ length: lines }, (_, i) => (
        <line key={i} data-part="line" x1={barLine(first)} y1={lineY(i + 1)} x2={barLine(last)} y2={lineY(i + 1)} stroke={color.faded} strokeWidth={rule.hair} />
      ))}
      {bars.map((bar) => (
        <line key={bar.index} data-part="bar-line" x1={barLine(bar.x0)} y1={top} x2={barLine(bar.x0)} y2={bottom} stroke={color.ink} strokeWidth={rule.fine} />
      ))}
      <line data-part="bar-line" x1={barLine(last)} y1={top} x2={barLine(last)} y2={bottom} stroke={color.ink} strokeWidth={rule.fine} />
      {bars.map((bar, i) => (
        <g key={bar.index} role="group" aria-label={`Bar ${bar.label}`} aria-hidden={bar.index < firstSeen || bar.index > lastSeen ? true : undefined} data-bar={bar.index}>
          {printed[i]}
        </g>
      ))}
      <g aria-hidden="true">{drawn}</g>
    </svg>
  );
});
