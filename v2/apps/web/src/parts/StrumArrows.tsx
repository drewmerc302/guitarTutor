import type { StrumSlotVM } from "@gt/contracts";
import { memo, type ReactNode } from "react";
import { round } from "./type";

export interface StrumArrowsProps {
  readonly slots: readonly Pick<StrumSlotVM, "dir" | "contact" | "strike">[];
  readonly slotsPerBeat: number;
}

const HEIGHT = 20;
/** Between the beats. */
const GAP = 3;
/** Pixels a slot takes: patterns with many are drawn closer together, so that all of them are about as wide. */
const slotWidth = (count: number): number => (count > 12 ? 7 : count > 8 ? 7.5 : 10);

/** A strumming pattern as small arrows on one line, in the color of the words beside it: a dot where the hand misses, a short arrow for a light strum, a cross on a chuck. */
export const StrumArrows = memo(function StrumArrows({ slots, slotsPerBeat }: StrumArrowsProps): ReactNode {
  const wide = slotWidth(slots.length);
  const beats = Math.ceil(slots.length / slotsPerBeat);
  const width = round(slots.length * wide + (beats - 1) * GAP);
  return (
    <svg className="op-strum-arrows" data-part="strum-arrows" aria-hidden="true" width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`}>
      {slots.map((s, i) => {
        const x = round(i * wide + Math.floor(i / slotsPerBeat) * GAP + wide / 2);
        if (!s.contact) return <circle key={i} cx={x} cy={HEIGHT / 2} r={1.2} />;
        const off = s.strike === "light" ? 4 : 1;
        const [tail, neck, tip] = s.dir === "down" ? [off, HEIGHT - off - 6, HEIGHT - off] : [HEIGHT - off, off + 6, off];
        return (
          <g key={i}>
            <path d={`M${x - 1},${tail}V${neck}H${round(x - 3.4)}L${x},${tip}L${round(x + 3.4)},${neck}H${x + 1}V${tail}Z`} />
            {s.strike === "chuck" ? <path d={`M${x - 3},${HEIGHT / 2 - 6}l6,6m0,-6l-6,6`} fill="none" stroke="currentColor" strokeWidth={1.4} /> : null}
          </g>
        );
      })}
    </svg>
  );
});
