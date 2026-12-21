import type { BendGaugeVM } from "@gt/contracts";
import type { ReactNode } from "react";
import { color, font, rule } from "../../design";
import { bendName } from "../../neck";
import { usePlayFrame } from "../../session";

const NONE: readonly BendGaugeVM[] = [];

/** Same bends, same place in them: nothing to draw again. */
function same(a: readonly BendGaugeVM[], b: readonly BendGaugeVM[]): boolean {
  return a.length === b.length && a.every((g, i) => g.eventId === b[i]?.eventId && g.current === b[i]?.current && g.phase === b[i]?.phase);
}

const WIDTH = 220;
const HEIGHT = 40;
const LABEL = 78;
const TRACK = { x: LABEL, w: WIDTH - LABEL - 6, y: 12, h: 16 };

/** One bend: its amount in wood type and a ladder in half steps that fills as the string is pushed up. */
function Gauge({ gauge }: { gauge: BendGaugeVM }): ReactNode {
  const steps = Math.max(1, Math.ceil(gauge.target * 2));
  const full = Math.max(1e-6, steps / 2);
  const fill = Math.min(1, Math.max(0, gauge.current / full));
  const goal = Math.min(1, gauge.target / full);
  return (
    <svg
      className="play-gauge"
      data-part="bend-gauge"
      role="img"
      aria-label={`Bend gauge: ${bendName(gauge.label)}`}
      width={WIDTH}
      height={HEIGHT}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
    >
      <text x={0} y={HEIGHT / 2} dy="0.36em" fontFamily={font.display} fontWeight={900} fontSize={30} fill={color.ink} aria-hidden="true">
        {gauge.label.toUpperCase()}
      </text>
      <rect x={TRACK.x} y={TRACK.y} width={TRACK.w} height={TRACK.h} fill={color.paper} stroke={color.ink} strokeWidth={rule.plain} aria-hidden="true" />
      <rect
        data-part="bend-fill"
        data-fill={String(Math.round(fill * 100) / 100)}
        x={TRACK.x}
        y={TRACK.y}
        width={TRACK.w * fill}
        height={TRACK.h}
        fill={color.ink}
        aria-hidden="true"
      />
      {Array.from({ length: steps - 1 }, (_, i) => (
        <path key={i} d={`M${TRACK.x + (TRACK.w * (i + 1)) / steps},${TRACK.y - 5} v${TRACK.h + 10}`} stroke={color.ink} strokeWidth={rule.fine} aria-hidden="true" />
      ))}
      <path d={`M${TRACK.x + TRACK.w * goal},${TRACK.y - 8} v${TRACK.h + 16}`} stroke={color.ink} strokeWidth={rule.heavy} aria-hidden="true" />
    </svg>
  );
}

/** The bends in progress, as gauges; nothing at all when no string is bent. No live region: it is drawn, not announced. */
export function BendGauge(): ReactNode {
  const bends = usePlayFrame((f) => f?.bends ?? NONE, same);
  if (bends.length === 0) return null;
  return (
    <div className="play-gauges">
      {bends.map((g) => (
        <Gauge key={g.eventId} gauge={g} />
      ))}
    </div>
  );
}
