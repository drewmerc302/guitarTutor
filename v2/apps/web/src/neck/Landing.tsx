import type { Point } from "@gt/contracts";
import type { ReactNode } from "react";
import { color, font, rule } from "../design";
import { fmt } from "../reference/geometry";
import { labelPx } from "./layout";

/** What a neck that follows a song shows round the notes of now. Places are in the unit box of the neck; for sight only. */
export interface NeckFollow {
  /** The markers, by `MarkerVM.key`, of scale notes that are not in the chord: small, thin and faded. */
  quiet: ReadonlySet<string>;
  /** The same scale on the rest of the neck, each a dot. */
  dots: readonly Point[];
  /** Where to land on the next chord: dashed, and the line closes as the chord comes. `held` is round a note of now. */
  landings: readonly { at: Point; label: string; held: boolean }[];
  /** The step from a note of now to a landing. */
  moves: readonly { from: Point; to: Point }[];
  /** Where a guitar plays that is to be listened to. A ring waits at each place, and the page shows the one of the note that sounds. */
  solo?: readonly Point[];
  /** The same places get a dashed ring too, which the page shows at the note that comes next. */
  next?: true;
}

/** The line that closes round a landing: a circle 100 long, of which the page sets how much is drawn. */
export const LANDING_LINE = "landing-line";
/** The ring round the note a guitar plays; hidden until the page shows it. */
export const SOLO_RING = "solo-ring";
/** The dashed ring round the note that comes next; hidden until the page shows it. */
export const NEXT_RING = "next-ring";
/** How much of it that is, of 100, as the value of its `stroke-dasharray`. */
export const landingDash = (done: number): string => `${fmt(Math.min(100, Math.max(0, done)))} 100`;

const DOT = 4;
/** Pixels between a note of now and the ring round it. */
const HELD_GAP = 5;
const RING = 4;
const HEAD = 9;
const SOLO = 5;

export function ScaleDots({ dots, px }: { readonly dots: readonly Point[]; px(p: Point): Point }): ReactNode {
  return (
    <g data-layer="scale-dots" aria-hidden="true">
      {dots.map((dot) => {
        const { x, y } = px(dot);
        return <circle key={`${String(x)} ${String(y)}`} cx={x} cy={y} r={DOT} fill={color.ink} fillOpacity={0.45} />;
      })}
    </g>
  );
}

/** An arrow from the edge of a note to the edge of the place to land on. */
function Step({ from, to, r }: { from: Point; to: Point; r: number }): ReactNode {
  const long = Math.hypot(to.x - from.x, to.y - from.y);
  const u = { x: (to.x - from.x) / Math.max(1, long), y: (to.y - from.y) / Math.max(1, long) };
  const on = (d: number, side = 0): string => `${fmt(from.x + u.x * d - u.y * side)},${fmt(from.y + u.y * d + u.x * side)}`;
  const tip = long - r - 2;
  const start = r + 1;
  // Two frets that are close leave room for the head alone.
  if (tip - start < 4) return null;
  const neck = Math.max(start, tip - HEAD + 1);
  const d = `M${on(start)} L${on(neck)}`;
  return (
    <g data-part="landing-step">
      <path d={d} stroke={color.paper} strokeWidth={8} />
      <path d={d} stroke={color.go} strokeWidth={3.5} />
      <polygon points={`${on(tip)} ${on(Math.max(start, tip - HEAD), 6)} ${on(Math.max(start, tip - HEAD), -6)}`} fill={color.go} stroke={color.paper} strokeWidth={1} />
    </g>
  );
}

/** Where to land, over the notes of now. */
export function Landings({ follow: { landings, moves }, px, radius, limit }: { readonly follow: NeckFollow; px(p: Point): Point; readonly radius: number; /** The most a ring may reach. */ readonly limit: number }): ReactNode {
  return (
    <g data-layer="landings" aria-hidden="true" pointerEvents="none">
      {moves.map(({ from, to }) => (
        <Step key={`${String(to.x)} ${String(to.y)}`} from={px(from)} to={px(to)} r={radius} />
      ))}
      {landings.map(({ at, label, held }) => {
        const { x, y } = px(at);
        const r = fmt(held ? Math.max(radius + 2, Math.min(radius + HELD_GAP, limit - RING / 2)) : radius);
        const text = labelPx(radius, [...label].length);
        return (
          <g key={`${String(x)} ${String(y)}`} data-part="landing" data-held={held ? "" : undefined} transform={`translate(${String(x)} ${String(y)})`}>
            {held ? null : <circle r={r} fill={color.paper} />}
            {/* Paper under the dashes, so that they are seen on ink too. */}
            <circle r={r} fill="none" stroke={color.paper} strokeWidth={RING + 2} />
            <circle r={r} fill="none" stroke={color.go} strokeWidth={rule.plain} strokeDasharray="7 5" />
            <circle data-part={LANDING_LINE} r={r} fill="none" stroke={color.go} strokeWidth={RING} pathLength={100} strokeDasharray={landingDash(0)} transform="rotate(-90)" />
            {held ? null : (
              <text dy="0.4em" textAnchor="middle" fontFamily={font.display} fontSize={text} fontWeight={800} fill={color.go}>
                {label}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** The rings round the notes that a guitar plays, over everything else: whole and dark, where a dashed one is for later. */
export function SoloRings({ places, px, radius, next = false }: { readonly places: readonly Point[]; px(p: Point): Point; readonly radius: number; readonly next?: boolean | undefined }): ReactNode {
  const r = fmt(radius + SOLO);
  return (
    <g data-layer="solo" aria-hidden="true" pointerEvents="none">
      {places.map((at) => {
        const { x, y } = px(at);
        return (
          <g key={`${String(x)} ${String(y)}`} data-part={SOLO_RING} visibility="hidden" transform={`translate(${String(x)} ${String(y)})`}>
            <circle r={r} fill="none" stroke={color.paper} strokeWidth={SOLO + 4} />
            <circle r={r} fill="none" stroke={color.ink} strokeWidth={SOLO} />
          </g>
        );
      })}
      {(next ? places : []).map((at) => {
        const { x, y } = px(at);
        return (
          <g key={`${String(x)} ${String(y)}`} data-part={NEXT_RING} visibility="hidden" transform={`translate(${String(x)} ${String(y)})`}>
            <circle r={r} fill="none" stroke={color.paper} strokeWidth={SOLO + 3} />
            <circle r={r} fill="none" stroke={color.go} strokeWidth={rule.plain} strokeDasharray="7 5" />
          </g>
        );
      })}
    </g>
  );
}
