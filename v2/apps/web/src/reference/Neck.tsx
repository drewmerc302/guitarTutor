import type { MarkerVM, NeckVM, Point, StringVM } from "@gt/contracts";
import type { ReactElement } from "react";
import { fmt, innerBox, markerRadius, neckPadding, pointsAttr, stringPath, toPx, type Box, type Size } from "./geometry";
import { markerStyle, type MarkerStyle } from "./markerStyle";
import { colorFor, GREY, textColorOn } from "./palette";

/**
 * Reference neck renderer (harness-only, unstyled): plain SVG that draws the
 * view-models it is given and computes no music. Positions come from the
 * unit-box points in the view-models; the only arithmetic here is scaling them
 * to pixels.
 */
export interface NeckProps {
  neck: NeckVM;
  markers: readonly MarkerVM[];
  strings: readonly StringVM[];
  size: Size;
  /** Accessible title of the whole drawing. */
  title: string;
  /** Wall-clock milliseconds for the 120 ms link arcs; without it the arcs are always drawn. */
  nowMs?: number;
}

const INK = "#212121";
const BASE_STROKE = 1.2;

function dashFor(outline: MarkerStyle["outline"]): { strokeDasharray?: string; strokeLinecap?: "round" } {
  if (outline === "dashed") return { strokeDasharray: "4 3" };
  if (outline === "dotted") return { strokeDasharray: "0.1 3.2", strokeLinecap: "round" };
  return {};
}

interface MarkerGlyphProps {
  marker: MarkerVM;
  at: Point;
  radius: number;
}

function MarkerGlyph({ marker: m, at, radius }: MarkerGlyphProps) {
  const style = markerStyle(m.kind, m.tier, m.shape);
  const color = style.grey ? GREY.fill : colorFor(m.colorKey);
  const r = radius * style.scale;
  const sw = BASE_STROKE * style.weight;
  const line = style.grey ? GREY.stroke : INK;
  // Hollow and translucent markers carry their colour in the outline.
  const ring = style.fill === "solid" ? line : color;
  const dash = dashFor(style.outline);
  const fillProps =
    style.fill === "solid"
      ? { fill: color }
      : style.fill === "faint"
        ? { fill: color, fillOpacity: 0.35 }
        : { fill: "none" };
  const labelFill = style.fill === "solid" ? textColorOn(color) : INK;

  let body: ReactElement;
  switch (m.shape) {
    case "dot":
      body = <circle data-part="body" r={fmt(r)} fill={color} />;
      break;
    case "diamond": {
      const d = fmt(r * 1.2);
      body = (
        <polygon
          data-part="body"
          points={`0,${-d} ${d},0 0,${d} ${-d},0`}
          {...fillProps}
          stroke={ring}
          strokeWidth={fmt(sw)}
          {...dash}
        />
      );
      break;
    }
    case "cross": {
      const d = fmt(r * 0.75);
      body = (
        <>
          <circle r={fmt(r)} fill={color} fillOpacity={0.25} stroke={line} strokeWidth={fmt(BASE_STROKE)} strokeDasharray="2 2" />
          <path
            data-part="body"
            d={`M${-d},${-d} L${d},${d} M${-d},${d} L${d},${-d}`}
            fill="none"
            stroke={style.grey ? GREY.stroke : color === "#ffffff" ? INK : color}
            strokeWidth={fmt(sw + 1.5)}
            strokeLinecap="round"
          />
        </>
      );
      break;
    }
    case "bracket": {
      const x = fmt(r * 1.35);
      const h = fmt(r * 1.1);
      const t = fmt(r * 0.35);
      body = (
        <>
          <circle data-part="body" r={fmt(r)} {...fillProps} stroke={ring} strokeWidth={fmt(sw)} {...dash} />
          <path
            d={`M${-x + t},${-h} L${-x},${-h} L${-x},${h} L${-x + t},${h} M${x - t},${-h} L${x},${-h} L${x},${h} L${x - t},${h}`}
            fill="none"
            stroke={INK}
            strokeWidth={fmt(BASE_STROKE + 0.8)}
          />
        </>
      );
      break;
    }
    case "ring":
    case "circle":
      body = (
        <>
          {style.fill === "none" ? (
            // Dark underlay so a light colour (an open-string finger) stays visible.
            <circle r={fmt(r)} fill="none" stroke={INK} strokeWidth={fmt(sw + 2)} />
          ) : null}
          <circle data-part="body" r={fmt(r)} {...fillProps} stroke={ring} strokeWidth={fmt(sw)} {...dash} />
          {style.outline === "double" ? (
            <>
              <circle r={fmt(r * 1.28)} fill="none" stroke={INK} strokeWidth={fmt(BASE_STROKE)} />
              <circle r={fmt(r * 0.62)} fill="none" stroke={ring} strokeWidth={fmt(sw)} />
            </>
          ) : null}
        </>
      );
      break;
  }

  const fontSize = fmt(Math.max(8, radius * 0.95));
  const showProgress = m.kind === "active" && m.progress !== undefined && m.progress < 1;
  return (
    <g
      role="img"
      aria-label={m.a11yLabel}
      data-marker=""
      data-key={m.key}
      data-kind={m.kind}
      data-tier={m.tier}
      data-color-key={m.colorKey}
      data-string={m.string}
      data-fret={m.fret}
      data-cx={at.x}
      data-cy={at.y}
      transform={`translate(${at.x} ${at.y})`}
      opacity={style.opacity === 1 ? undefined : style.opacity}
    >
      <title>{m.a11yLabel}</title>
      {m.kind === "active" && m.progress !== undefined ? (
        <>
          <circle data-part="progress-track" r={fmt(radius * 1.38)} fill="none" stroke={GREY.fill} strokeWidth={1} />
          {showProgress ? (
            // The thin arc empties as the note runs out: it covers what is left, from the top, clockwise.
            <circle
              data-part="progress"
              r={fmt(radius * 1.38)}
              fill="none"
              stroke={INK}
              strokeWidth={2.5}
              pathLength={1}
              strokeDasharray={`${fmt(1 - m.progress)} 2`}
              transform="rotate(-90)"
            />
          ) : null}
        </>
      ) : null}
      {body}
      {m.label === null ? null : (
        <text
          data-part="label"
          textAnchor="middle"
          dy="0.35em"
          fontFamily="sans-serif"
          fontSize={fontSize}
          fontWeight="bold"
          fill={labelFill}
          {...(style.fill === "solid" ? {} : { stroke: "#ffffff", strokeWidth: 2.5, paintOrder: "stroke" })}
        >
          {m.label}
        </text>
      )}
      {m.badge === undefined ? null : (
        <g data-part="badge" transform={`translate(${fmt(radius * 0.95)} ${fmt(-radius * 0.95)})`}>
          <rect x={-8} y={-6} width={16} height={12} rx={3} fill={INK} />
          <text textAnchor="middle" dy="0.35em" fontFamily="sans-serif" fontSize={9} fill="#ffffff">
            {m.badge}
          </text>
        </g>
      )}
    </g>
  );
}

function rectPx(rect: { x: number; y: number; w: number; h: number }, box: Box): Box {
  const a = toPx({ x: rect.x, y: rect.y }, box);
  return { x: a.x, y: a.y, w: fmt(rect.w * box.w), h: fmt(rect.h * box.h) };
}

export function Neck({ neck, markers, strings, size, title }: NeckProps) {
  const box = innerBox(size, neckPadding(neck.orientation));
  const radius = fmt(markerRadius(neck, box));
  const horizontal = neck.orientation === "horizontal";
  const ordered = [...markers].sort((a, b) => a.z - b.z);
  const open = neck.openColumn === null ? null : rectPx(neck.openColumn, box);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={title}
      data-reference="neck"
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
    >
      <title>{title}</title>
      <rect width={size.width} height={size.height} fill="#ffffff" />
      <rect x={box.x} y={box.y} width={box.w} height={box.h} fill="#f7f1e3" stroke="#bdbdbd" strokeWidth={1} />
      {open === null ? null : (
        <rect data-part="open-column" x={open.x} y={open.y} width={open.w} height={open.h} fill="#e8dfc9" />
      )}
      {neck.fretWires.map((w) => {
        const a = toPx(w.line.from, box);
        const b = toPx(w.line.to, box);
        return <line key={w.fret} data-fret-wire={w.fret} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#9e9e9e" strokeWidth={1.5} />;
      })}
      {neck.nut === null
        ? null
        : (() => {
            const a = toPx(neck.nut.line.from, box);
            const b = toPx(neck.nut.line.to, box);
            const capo = neck.nut.kind === "capo";
            return (
              <line
                data-part={neck.nut.kind}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={capo ? "#6d4c41" : INK}
                strokeWidth={capo ? 9 : 5}
                strokeLinecap={capo ? "round" : "butt"}
              />
            );
          })()}
      {neck.inlays.flatMap((inlay) =>
        inlay.at.map((p, i) => {
          const c = toPx(p, box);
          return (
            <circle key={`${inlay.fret}:${i}`} data-part="inlay" cx={c.x} cy={c.y} r={fmt(radius * 0.4)} fill="#d7ccc8" />
          );
        }),
      )}
      {strings.map((s) => (
        <polyline
          key={s.string}
          data-string-line={s.string}
          points={pointsAttr(stringPath(s.line, s.deflection, box))}
          fill="none"
          stroke="#616161"
          strokeWidth={fmt(1 + ((s.string - 1) / Math.max(1, neck.strings)) * 1.8)}
          strokeLinejoin="round"
        />
      ))}
      {neck.fretNumbers.map((n) => {
        const p = toPx(n.at, box);
        return (
          <text
            key={n.fret}
            data-part="fret-number"
            x={horizontal ? p.x : fmt(p.x + 8)}
            y={horizontal ? fmt(p.y + 14) : p.y}
            dy={horizontal ? undefined : "0.35em"}
            textAnchor={horizontal ? "middle" : "start"}
            fontFamily="sans-serif"
            fontSize={11}
            fill="#424242"
          >
            {n.label}
          </text>
        );
      })}
      {ordered.map((m) => (
        <MarkerGlyph key={m.key} marker={m} at={toPx(m.at, box)} radius={radius} />
      ))}
    </svg>
  );
}
