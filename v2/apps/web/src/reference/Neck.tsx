import type { MarkerColorKey, MarkerKind, MarkerShape, MarkerTier, MarkerVM, NeckVM, StringVM } from "@gt/contracts";
import { memo, useMemo, useRef, type ReactElement } from "react";
import {
  fmt,
  inZOrder,
  innerBox,
  labelFontSize,
  markerRadius,
  neckPadding,
  pointsAttr,
  stringPath,
  toPx,
  type Box,
  type Size,
} from "./geometry";
import { linkArcShape, linkArcVisible, trackFirstSeen } from "./linkArc";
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
  /** Accessible name of the whole drawing (the svg is a group, so the marker names inside it are reachable). */
  title: string;
  /**
   * Wall-clock milliseconds, supplied by the caller each frame, for the 120 ms
   * link arcs (02 section 5.2): an arc is drawn while `nowMs` is less than 120
   * ms after the first `nowMs` at which its marker appeared with a `link`.
   * Left out (static rendering, the golden snapshots) the arcs are always drawn.
   */
  nowMs?: number;
}

const INK = "#212121";
const BASE_STROKE = 1.2;

function dashFor(outline: MarkerStyle["outline"]): { strokeDasharray?: string; strokeLinecap?: "round" } {
  if (outline === "dashed") return { strokeDasharray: "4 3" };
  if (outline === "dotted") return { strokeDasharray: "0.1 3.2", strokeLinecap: "round" };
  return {};
}

/**
 * Primitive props only, so `memo` skips a marker whose view-model did not
 * change even though the view-model objects themselves are new every frame.
 */
interface MarkerGlyphProps {
  markerKey: string;
  kind: MarkerKind;
  tier: MarkerTier | undefined;
  shape: MarkerShape;
  colorKey: MarkerColorKey;
  label: string | null;
  badge: string | undefined;
  progress: number | undefined;
  a11yLabel: string;
  string: number;
  fret: number;
  x: number;
  y: number;
  radius: number;
}

const MarkerGlyph = memo(function MarkerGlyph(p: MarkerGlyphProps) {
  const style = markerStyle(p.kind, p.tier, p.shape);
  const color = style.grey ? GREY.fill : colorFor(p.colorKey);
  const r = p.radius * style.scale;
  const sw = BASE_STROKE * style.weight;
  const line = style.grey ? GREY.stroke : INK;
  // Hollow and translucent markers carry their colour in the outline.
  const ring = style.fill === "solid" ? line : color;
  const dash = dashFor(style.outline);
  // A dimmed marker fades its fill only; the label text and outline stay at full contrast.
  const fillProps =
    style.fill === "solid"
      ? style.opacity < 1
        ? { fill: color, fillOpacity: style.opacity }
        : { fill: color }
      : style.fill === "faint"
        ? { fill: color, fillOpacity: 0.35 * style.opacity }
        : { fill: "none" };
  const labelFill = style.fill === "solid" ? textColorOn(color) : INK;

  let body: ReactElement;
  switch (p.shape) {
    case "dot":
      body = <circle data-part="body" r={fmt(r)} {...fillProps} />;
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

  const fontSize = labelFontSize(p.radius, style.scale, p.label === null ? 1 : [...p.label].length);
  const showProgress = p.kind === "active" && p.progress !== undefined && p.progress < 1;
  return (
    <g
      role="img"
      aria-label={p.a11yLabel}
      data-marker=""
      data-key={p.markerKey}
      data-kind={p.kind}
      data-tier={p.tier}
      data-color-key={p.colorKey}
      data-string={p.string}
      data-fret={p.fret}
      data-cx={p.x}
      data-cy={p.y}
      transform={`translate(${p.x} ${p.y})`}
    >
      {p.kind === "active" && p.progress !== undefined ? (
        <>
          <circle data-part="progress-track" r={fmt(p.radius * 1.38)} fill="none" stroke={GREY.fill} strokeWidth={1} />
          {showProgress ? (
            // The thin arc empties as the note runs out: it covers what is left, from the top, clockwise.
            <circle
              data-part="progress"
              r={fmt(p.radius * 1.38)}
              fill="none"
              stroke={INK}
              strokeWidth={2.5}
              pathLength={1}
              strokeDasharray={`${fmt(1 - (p.progress ?? 0))} 2`}
              transform="rotate(-90)"
            />
          ) : null}
        </>
      ) : null}
      {body}
      {p.label === null ? null : (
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
          {p.label}
        </text>
      )}
      {p.badge === undefined ? null : (
        <g data-part="badge" transform={`translate(${fmt(p.radius * 0.95)} ${fmt(-p.radius * 0.95)})`}>
          <rect x={-8} y={-6} width={16} height={12} rx={3} fill={INK} />
          <text textAnchor="middle" dy="0.35em" fontFamily="sans-serif" fontSize={9} fill="#ffffff">
            {p.badge}
          </text>
        </g>
      )}
    </g>
  );
});

function rectPx(rect: { x: number; y: number; w: number; h: number }, box: Box): Box {
  const a = toPx({ x: rect.x, y: rect.y }, box);
  return { x: a.x, y: a.y, w: fmt(rect.w * box.w), h: fmt(rect.h * box.h) };
}

interface BoardProps {
  neck: NeckVM;
  box: Box;
  radius: number;
  width: number;
  height: number;
}

/** Background, board, open column, fret wires, nut or capo and inlays: static while the neck and size are. */
const Board = memo(function Board({ neck, box, radius, width, height }: BoardProps) {
  const open = neck.openColumn === null ? null : rectPx(neck.openColumn, box);
  return (
    <>
      <rect width={width} height={height} fill="#ffffff" />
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
    </>
  );
});

/** Fret numbers: static while the neck and size are. */
const FretNumbers = memo(function FretNumbers({ neck, box }: { neck: NeckVM; box: Box }) {
  const horizontal = neck.orientation === "horizontal";
  // Upright they stand beside the lowest string: on the left, for a left-handed player on the right.
  const left = neck.handedness === "right";
  return (
    <>
      {neck.fretNumbers.map((n) => {
        const p = toPx(n.at, box);
        return (
          <text
            key={n.fret}
            data-part="fret-number"
            x={horizontal ? p.x : fmt(p.x + (left ? -8 : 8))}
            y={horizontal ? fmt(p.y + 14) : p.y}
            dy={horizontal ? undefined : "0.35em"}
            textAnchor={horizontal ? "middle" : left ? "end" : "start"}
            fontFamily="sans-serif"
            fontSize={11}
            fill="#424242"
          >
            {n.label}
          </text>
        );
      })}
    </>
  );
});

const LINK_STROKE = "#212121";

/** A link arc (hammer-on, pull-off) or slide line, decorative: the marker's own name carries the technique. */
function LinkArc({ marker, box }: { marker: MarkerVM & { link: NonNullable<MarkerVM["link"]> }; box: Box }) {
  const from = toPx(marker.link.from, box);
  const to = toPx(marker.at, box);
  const shape = linkArcShape(from, to, marker.link.via);
  const dashed = marker.link.via === "pull";
  return (
    <g data-kind="link-arc" data-via={marker.link.via} data-marker-key={marker.key} aria-hidden="true" pointerEvents="none">
      <path d={shape.path} fill="none" stroke="#ffffff" strokeWidth={5} strokeLinecap="round" />
      <path
        d={shape.path}
        fill="none"
        stroke={LINK_STROKE}
        strokeWidth={2}
        strokeLinecap="round"
        {...(dashed ? { strokeDasharray: "4 3" } : {})}
      />
      {shape.head === null ? null : <polygon points={shape.head} fill={LINK_STROKE} stroke="#ffffff" strokeWidth={1} />}
      {shape.label === null ? null : (
        <text
          data-part="link-label"
          x={shape.labelAt.x}
          y={shape.labelAt.y}
          dy="0.35em"
          textAnchor="middle"
          fontFamily="sans-serif"
          fontSize={11}
          fontWeight="bold"
          fill={LINK_STROKE}
          stroke="#ffffff"
          strokeWidth={3}
          paintOrder="stroke"
        >
          {shape.label}
        </text>
      )}
    </g>
  );
}

const hasLink = (m: MarkerVM): m is MarkerVM & { link: NonNullable<MarkerVM["link"]> } =>
  m.kind === "active" && m.link !== undefined;

export function Neck({ neck, markers, strings, size, title, nowMs }: NeckProps) {
  // Per-neck values depend on the neck and the size only, not on the frame.
  const box = useMemo(
    () => innerBox({ width: size.width, height: size.height }, neckPadding(neck.orientation, neck.handedness)),
    [neck.orientation, neck.handedness, size.width, size.height],
  );
  const radius = useMemo(() => fmt(markerRadius(neck, box)), [neck, box]);
  const ordered = useMemo(() => inZOrder(markers), [markers]);

  // First wall-clock time each linked marker was seen, for the 120 ms arc window.
  const firstSeen = useRef(new Map<string, number>());
  const linked = ordered.filter(hasLink);
  trackFirstSeen(
    firstSeen.current,
    linked.map((m) => m.key),
    nowMs,
  );

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="group"
      aria-label={title}
      data-reference="neck"
      width={size.width}
      height={size.height}
      viewBox={`0 0 ${size.width} ${size.height}`}
    >
      <Board neck={neck} box={box} radius={radius} width={size.width} height={size.height} />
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
      <FretNumbers neck={neck} box={box} />
      {ordered.map((m) => {
        const at = toPx(m.at, box);
        return (
          <MarkerGlyph
            key={m.key}
            markerKey={m.key}
            kind={m.kind}
            tier={m.tier}
            shape={m.shape}
            colorKey={m.colorKey}
            label={m.label}
            badge={m.badge}
            progress={m.progress}
            a11yLabel={m.a11yLabel}
            string={m.string}
            fret={m.fret}
            x={at.x}
            y={at.y}
            radius={radius}
          />
        );
      })}
      {linked.map((m) =>
        linkArcVisible(firstSeen.current.get(m.key), nowMs) ? <LinkArc key={m.key} marker={m} box={box} /> : null,
      )}
    </svg>
  );
}
