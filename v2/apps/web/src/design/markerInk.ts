import type { MarkerColorKey, OverlayMembership } from "@gt/contracts";
import type { InkName } from "./tokens";

/** How the fill is printed. Everything but `solid` is a pattern in ink around a plain centre, so a label stays readable. */
export type InkPattern = "solid" | "halftone" | "stripes" | "grid" | "half";

/** The key-plate outline round the disc. */
export type InkOutline = "plain" | "heavy" | "double" | "dashed";

/**
 * How a marker colour key is printed. Within one key family no two members
 * share the same pattern, outline and numeral, so a family can be read without
 * seeing colour.
 */
export interface MarkerInk {
  fill: InkName;
  pattern: InkPattern;
  outline: InkOutline;
  /** Ink the label is printed in. */
  label: "ink" | "paper";
  /** Numeral that always goes with the colour (the fretting finger), or null. */
  numeral: string | null;
}

/** The ink for a marker colour key; total over `MarkerColorKey`. */
export function markerInk(key: MarkerColorKey): MarkerInk {
  throw new Error(`not implemented: ${key}`);
}

/**
 * The fill for a marker's membership in a two-lens overlay: `a` one spot ink,
 * `b` the other, `both` what the two give overprinted. Not wired up yet:
 * `MarkerVM` does not carry the membership.
 */
export function overlayInk(membership: OverlayMembership): InkName {
  throw new Error(`not implemented: ${membership}`);
}
