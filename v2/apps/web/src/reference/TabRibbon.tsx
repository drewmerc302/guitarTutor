import type { RibbonBar, RibbonGlyph, TabRibbonVM } from "@gt/contracts";
import { memo } from "react";
import { fretDescription, glyphDescription, glyphText, loopDescription } from "./glyphs";
import { fmt, innerBox, ribbonLineY, type Box, type Size } from "./geometry";

/**
 * Reference tab ribbon (harness-only, unstyled): tab lines with bars, columns
 * of fret numbers, technique glyphs, the playhead and the loop span. Draws the
 * `TabRibbonVM` and nothing else.
 */
export interface TabRibbonProps {
  ribbon: TabRibbonVM;
  size: Size;
  /** Accessible title; defaults to "Tab ribbon". */
  title?: string;
}

const INK = "#212121";
/** Room above the lines for bar numbers and the palm-mute and let-ring rows. */
const TOP = 44;

interface GlyphProps {
  glyph: RibbonGlyph;
  box: Box;
  lines: number;
}

function GlyphShape({ glyph, box, lines }: GlyphProps) {
  const x1 = fmt(box.x + glyph.x * box.w);
  const x2 = fmt(box.x + (glyph.x2 ?? glyph.x) * box.w);
  const gap = lines > 1 ? box.h / (lines - 1) : box.h;
  const rise = fmt(Math.min(22, Math.max(10, gap * 0.85)));
  const y = glyph.string === undefined ? undefined : ribbonLineY(glyph.string, lines, box);
  const text = glyphText(glyph);

  switch (glyph.kind) {
    case "bend": {
      const base = (y ?? box.y) - 5;
      const top = fmt(base - rise);
      const x = fmt(x1 + 8);
      return (
        <>
          <path d={`M${x1 + 3},${base} C${x1 + 9},${base} ${x},${base - 3} ${x},${top + 3}`} fill="none" stroke={INK} strokeWidth={1.5} />
          <polygon points={`${x - 4},${top + 5} ${x + 4},${top + 5} ${x},${top - 1}`} fill={INK} />
          {text === "" ? null : (
            <text data-part="glyph-text" x={x} y={top - 4} textAnchor="middle" fontFamily="sans-serif" fontSize={10} fill={INK}>
              {text}
            </text>
          )}
        </>
      );
    }
    case "release": {
      const base = (y ?? box.y) - 5;
      const top = fmt(base - rise);
      const x = fmt(x1 + 8);
      return (
        <>
          <path d={`M${x1 + 3},${top} C${x},${top} ${x},${top + 3} ${x},${base - 4}`} fill="none" stroke={INK} strokeWidth={1.5} strokeDasharray="3 2" />
          <polygon points={`${x - 4},${base - 6} ${x + 4},${base - 6} ${x},${base}`} fill={INK} />
          <text data-part="glyph-text" x={fmt(x + 6)} y={top + 4} fontFamily="sans-serif" fontSize={9} fill={INK}>
            {text}
          </text>
        </>
      );
    }
    case "vibrato": {
      const base = (y ?? box.y) - 8;
      const pts: string[] = [];
      for (let i = 0, x = x1; x <= x2; i++, x += 3) pts.push(`${fmt(x)},${base + (i % 2 === 0 ? -2.5 : 2.5)}`);
      return <polyline points={pts.length < 2 ? `${x1},${base} ${x2},${base}` : pts.join(" ")} fill="none" stroke={INK} strokeWidth={1.2} />;
    }
    case "slur": {
      const base = (y ?? box.y) - 6;
      const mid = fmt((x1 + x2) / 2);
      return (
        <>
          <path d={`M${x1},${base} Q${mid},${base - 16} ${x2},${base}`} fill="none" stroke={INK} strokeWidth={1.2} />
          {text === "" ? null : (
            <text data-part="glyph-text" x={mid} y={base - 10} textAnchor="middle" fontFamily="sans-serif" fontSize={9} fill={INK}>
              {text}
            </text>
          )}
        </>
      );
    }
    case "slide": {
      const mid = y ?? box.y;
      const up = glyph.text !== "\\";
      return (
        <>
          <line x1={x1} y1={up ? mid + 5 : mid - 5} x2={x2} y2={up ? mid - 5 : mid + 5} stroke={INK} strokeWidth={1.5} />
          {text === "" ? null : (
            <text data-part="glyph-text" x={fmt((x1 + x2) / 2)} y={mid - 9} textAnchor="middle" fontFamily="sans-serif" fontSize={9} fill={INK}>
              {text}
            </text>
          )}
        </>
      );
    }
    case "palm-mute":
    case "let-ring": {
      const row = glyph.kind === "palm-mute" ? 26 : 38;
      return (
        <>
          <path
            d={`M${x1},${row + 4} V${row} H${x2} V${row + 4}`}
            fill="none"
            stroke={INK}
            strokeWidth={1.2}
            strokeDasharray={glyph.kind === "palm-mute" ? undefined : "3 2"}
          />
          <text data-part="glyph-text" x={fmt(x1 + 2)} y={row - 3} fontFamily="sans-serif" fontSize={9} fill={INK}>
            {text}
          </text>
        </>
      );
    }
    case "harmonic": {
      const cy = (y ?? box.y) - 10;
      return <polygon points={`${x1},${cy - 4.5} ${x1 + 4.5},${cy} ${x1},${cy + 4.5} ${x1 - 4.5},${cy}`} fill="none" stroke={INK} strokeWidth={1.2} />;
    }
    case "dead": {
      const cy = (y ?? box.y) - 10;
      return <path d={`M${x1 - 3.5},${cy - 3.5} L${x1 + 3.5},${cy + 3.5} M${x1 - 3.5},${cy + 3.5} L${x1 + 3.5},${cy - 3.5}`} stroke={INK} strokeWidth={1.5} />;
    }
    case "ghost": {
      const cy = (y ?? box.y) - 10;
      return <circle cx={x1} cy={cy} r={4} fill="none" stroke={INK} strokeWidth={1.2} strokeDasharray="1.5 1.5" />;
    }
    case "tap": {
      const cy = (y ?? box.y) - 10;
      return (
        <>
          <circle cx={x1} cy={cy} r={5.5} fill="#ffffff" stroke={INK} strokeWidth={1.2} />
          <text data-part="glyph-text" x={x1} y={cy} dy="0.35em" textAnchor="middle" fontFamily="sans-serif" fontSize={8} fontWeight="bold" fill={INK}>
            {text}
          </text>
        </>
      );
    }
  }
}

interface RibbonLayerProps {
  lines: number;
  bars: readonly RibbonBar[];
  glyphs: readonly RibbonGlyph[];
  loopX1: number | null;
  loopX2: number | null;
  width: number;
  height: number;
}

/**
 * Stable key for each glyph: its kind, line and amount text and its ordinal
 * among glyphs of that sort. Not its x, which changes as the window scrolls.
 */
function glyphKeys(glyphs: readonly RibbonGlyph[]): string[] {
  const count = new Map<string, number>();
  return glyphs.map((g) => {
    const base = `${g.kind}:${g.string ?? 0}:${g.text ?? ""}`;
    const n = count.get(base) ?? 0;
    count.set(base, n + 1);
    return `${base}:${n}`;
  });
}

/**
 * Everything but the playhead: lines, loop, bars, fret numbers and glyphs. It
 * is redrawn only when the window changes, not on every playhead move.
 */
const RibbonLayer = memo(function RibbonLayer({ lines, bars, glyphs, loopX1, loopX2, width, height }: RibbonLayerProps) {
  const box = innerBox({ width, height }, { left: 12, right: 12, top: TOP, bottom: 14 });
  const px = (x: number): number => fmt(box.x + x * box.w);
  const lineYs = Array.from({ length: lines }, (_, i) => ribbonLineY(i + 1, lines, box));
  const first = lineYs[0] ?? box.y;
  const last = lineYs[lineYs.length - 1] ?? box.y;
  const keys = glyphKeys(glyphs);

  return (
    <>
      <rect width={width} height={height} fill="#ffffff" />
      {loopX1 === null || loopX2 === null ? null : (
        <rect
          data-part="loop"
          role="img"
          aria-label={loopDescription({ x1: loopX1, x2: loopX2 }, bars)}
          x={px(loopX1)}
          y={fmt(first - 8)}
          width={fmt((loopX2 - loopX1) * box.w)}
          height={fmt(last - first + 16)}
          fill="#bbdefb"
          fillOpacity={0.5}
          stroke="#1565c0"
          strokeWidth={1}
        />
      )}
      {lineYs.map((y, i) => (
        <line key={i + 1} data-part="line" x1={box.x} y1={y} x2={fmt(box.x + box.w)} y2={y} stroke="#9e9e9e" strokeWidth={1} />
      ))}
      {bars.map((bar) => (
        <g key={bar.index} data-part="bar" data-index={bar.index}>
          <line x1={px(bar.x0)} y1={first} x2={px(bar.x0)} y2={last} stroke="#424242" strokeWidth={1.5} />
          <line x1={px(bar.x1)} y1={first} x2={px(bar.x1)} y2={last} stroke="#424242" strokeWidth={1.5} />
          <text data-part="bar-label" x={fmt(px(bar.x0) + 3)} y={12} fontFamily="sans-serif" fontSize={10} fill="#424242">
            {bar.label}
          </text>
        </g>
      ))}
      {bars.flatMap((bar) =>
        bar.columns.flatMap((column) =>
          column.frets.map((fret) => {
            const w = fmt(7 * fret.text.length + 5);
            const x = px(column.x);
            const y = ribbonLineY(fret.string, lines, box);
            return (
              <g key={fret.eventId} data-part="fret" data-string={fret.string} role="img" aria-label={fretDescription(fret)}>
                <rect x={fmt(x - w / 2)} y={fmt(y - 7)} width={w} height={14} fill="#ffffff" />
                <text x={x} y={y} dy="0.35em" textAnchor="middle" fontFamily="sans-serif" fontSize={12} fill={INK}>
                  {fret.text}
                </text>
              </g>
            );
          }),
        ),
      )}
      {glyphs.map((g, i) => (
        <g key={keys[i]} role="img" aria-label={glyphDescription(g)} data-glyph-kind={g.kind}>
          <GlyphShape glyph={g} box={box} lines={lines} />
        </g>
      ))}
    </>
  );
});

export function TabRibbon({ ribbon, size, title = "Tab ribbon" }: TabRibbonProps) {
  const box = innerBox(size, { left: 12, right: 12, top: TOP, bottom: 14 });
  const x = fmt(box.x + ribbon.playheadX * box.w);
  const first = ribbonLineY(1, ribbon.lines, box);
  const last = ribbonLineY(ribbon.lines, ribbon.lines, box);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="group"
      aria-label={title}
      data-reference="tab-ribbon"
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
    >
      <RibbonLayer
        lines={ribbon.lines}
        bars={ribbon.bars}
        glyphs={ribbon.glyphs}
        loopX1={ribbon.loop === null ? null : ribbon.loop.x1}
        loopX2={ribbon.loop === null ? null : ribbon.loop.x2}
        width={size.width}
        height={size.height}
      />
      {/* The playhead moves every frame and says nothing the bars do not: hidden from assistive technology. */}
      <g data-part="playhead" aria-hidden="true">
        <line x1={x} y1={fmt(first - 10)} x2={x} y2={fmt(last + 10)} stroke="#d32f2f" strokeWidth={2} />
        <polygon points={`${x - 5},${fmt(first - 16)} ${x + 5},${fmt(first - 16)} ${x},${fmt(first - 9)}`} fill="#d32f2f" />
      </g>
    </svg>
  );
}
