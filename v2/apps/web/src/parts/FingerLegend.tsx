import type { ReactNode } from "react";
import { color, markerInk, rule } from "../design";
import { Wood } from "./type";
import { FINGER_NAMES } from "./words";

export interface FingerLegendProps {
  /** True when the fingering was worked out by the app instead of coming with the piece. */
  suggested?: boolean;
  /** The size of Play's info row (DX-09): 22 px dots and the chrome's text. The colors are the neck's either way. */
  compact?: boolean;
}

const FINGERS = [1, 2, 3, 4] as const;

/** Which ink is which finger, with the numeral that stands beside it on the neck. */
export function FingerLegend({ suggested = false, compact = false }: FingerLegendProps): ReactNode {
  const r = compact ? 10 : 17;
  const side = 2 * (r + 2);
  return (
    <div className="op-legend" data-compact={compact ? "" : undefined}>
      <ul aria-label="Fingers">
        {FINGERS.map((finger) => (
          <li key={finger}>
            <svg width={side} height={side} viewBox={`${String(-side / 2)} ${String(-side / 2)} ${String(side)} ${String(side)}`} aria-hidden="true">
              <circle r={r} fill={color[markerInk(`finger:${finger}`).fill]} stroke={color.ink} strokeWidth={compact ? rule.fine : rule.plain} />
              <Wood x={0} y={0} px={compact ? 14 : 24}>
                {String(finger)}
              </Wood>
            </svg>
            <span className="op-hidden">{`${finger}: `}</span>
            {FINGER_NAMES[finger]}
          </li>
        ))}
      </ul>
      {suggested ? <p>Fingering: suggested</p> : null}
    </div>
  );
}
