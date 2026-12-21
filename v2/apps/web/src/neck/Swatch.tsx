import type { MarkerColorKey, MarkerRole, OverlayMembership } from "@gt/contracts";
import { useId, type ReactNode } from "react";
import { color, type InkPattern } from "../design";
import { markerLook } from "./look";

export interface SwatchProps {
  colorKey: MarkerColorKey;
  role: MarkerRole;
  /** In an overlay: which lens the ink stands for. */
  membership?: OverlayMembership | undefined;
}

const TILES: Record<Exclude<InkPattern, "solid">, { size: number; body: ReactNode }> = {
  halftone: { size: 5, body: <circle cx={2.5} cy={2.5} r={1.3} fill={color.ink} /> },
  stripes: { size: 5, body: <rect width={5} height={2} fill={color.ink} /> },
  grid: { size: 6, body: <path d="M0,0.75 H6 M0.75,0 V6" stroke={color.ink} strokeWidth={1.5} fill="none" /> },
  half: { size: 100, body: <rect y={0} width={100} height={50} fill={color.ink} /> },
};

/** One marker as the key shows it: the same ink, ring and pattern as on the neck, without a label. Decorative, the words beside it say what it is. */
export function Swatch({ colorKey, role, membership }: SwatchProps): ReactNode {
  const id = useId();
  const look = markerLook({ kind: "context", tier: "current", shape: "circle", role, colorKey, membership }, "explore");
  const r = 10.5;
  const tile = look.pattern === "solid" ? null : TILES[look.pattern];
  return (
    <svg data-part="swatch" width={32} height={32} viewBox="-16 -16 32 32" aria-hidden="true" focusable="false">
      {tile === null ? null : (
        <defs>
          <pattern id={id} width={tile.size} height={tile.size} patternUnits="userSpaceOnUse">
            {tile.body}
          </pattern>
        </defs>
      )}
      <circle r={r} fill={look.ground} stroke={look.edge} strokeWidth={look.edgeWidth} strokeDasharray={look.dash === "dashed" ? "5 3" : undefined} />
      {tile === null ? null : (
        <>
          <circle r={r - look.edgeWidth / 2} fill={`url(#${id})`} />
          <circle r={r * 0.68} fill={look.ground} />
        </>
      )}
      {look.double ? <circle r={r + look.edgeWidth / 2 + 3} fill="none" stroke={look.edge} strokeWidth={1.5} /> : null}
    </svg>
  );
}
