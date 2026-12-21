import type { ReactNode } from "react";
import { color, markerInk, rule } from "../design";
import { Wood } from "./type";
import { FINGER_NAMES } from "./words";

export interface FingerLegendProps {
  /** True when the fingering was worked out by the app instead of coming with the piece. */
  suggested?: boolean;
}

const FINGERS = [1, 2, 3, 4] as const;

/** Which ink is which finger, with the numeral that stands beside it on the neck. */
export function FingerLegend({ suggested = false }: FingerLegendProps): ReactNode {
  return (
    <div className="op-legend">
      <ul aria-label="Fingers">
        {FINGERS.map((finger) => (
          <li key={finger}>
            <svg width={38} height={38} viewBox="-19 -19 38 38" aria-hidden="true">
              <circle r={17} fill={color[markerInk(`finger:${finger}`).fill]} stroke={color.ink} strokeWidth={rule.plain} />
              <Wood x={0} y={0} px={24}>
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
