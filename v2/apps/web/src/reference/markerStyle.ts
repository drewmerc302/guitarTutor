import type { MarkerKind, MarkerShape, MarkerTier } from "@gt/contracts";

/**
 * How a marker is drawn, apart from its colour. Every kind and tier gets its
 * own combination of fill, outline, weight and size, so nothing is told apart
 * by colour alone.
 */
export interface MarkerStyle {
  /** Drawn in the neutral grey instead of the colour key (dimmed, visiting, rest-of-bar dots). */
  grey: boolean;
  /** `solid` colour fill, `faint` translucent fill, or `none` (a hollow ring). */
  fill: "solid" | "faint" | "none";
  outline: "solid" | "dashed" | "dotted" | "double" | "none";
  /** Outline weight as a multiple of the base stroke width. */
  weight: number;
  /** Size relative to the marker radius. */
  scale: number;
  opacity: number;
}

/**
 * The style for a marker of `kind`: active is a big solid disc with a heavy
 * outline, context a smaller solid disc, the dimmed tier a faded dotted grey
 * disc, visiting a dashed translucent grey disc, upcoming (next) a hollow
 * ring, the rest-of-bar lookahead a small grey dot, the bend origin a double
 * ring and the bend ghost a dotted translucent disc.
 */
export function markerStyle(kind: MarkerKind, tier: MarkerTier | undefined, shape: MarkerShape): MarkerStyle {
  switch (kind) {
    case "active":
      return { grey: false, fill: "solid", outline: "solid", weight: 2.5, scale: 1.1, opacity: 1 };
    case "context":
      return tier === "dimmed"
        ? { grey: true, fill: "solid", outline: "dotted", weight: 1.2, scale: 0.8, opacity: 0.5 }
        : { grey: false, fill: "solid", outline: "solid", weight: 1, scale: 0.8, opacity: 1 };
    case "visiting":
      return { grey: true, fill: "faint", outline: "dashed", weight: 1.2, scale: 0.75, opacity: 0.9 };
    case "upcoming":
      return shape === "dot"
        ? { grey: true, fill: "solid", outline: "none", weight: 0, scale: 0.3, opacity: 1 }
        : { grey: false, fill: "none", outline: "solid", weight: 2.5, scale: 1, opacity: 1 };
    case "bend-origin":
      return { grey: false, fill: "none", outline: "double", weight: 2, scale: 1, opacity: 1 };
    case "bend-ghost":
      return { grey: false, fill: "faint", outline: "dotted", weight: 2, scale: 1, opacity: 1 };
  }
}

/** A string that is equal for equal styles, for comparing and for tests. */
export function styleSignature(style: MarkerStyle): string {
  return [style.grey ? "grey" : "colour", style.fill, style.outline, style.weight, style.scale, style.opacity].join("/");
}
