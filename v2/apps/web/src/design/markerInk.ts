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

const spot = (fill: InkName, rest: Partial<Omit<MarkerInk, "fill">> = {}): MarkerInk => ({
  fill,
  pattern: "solid",
  outline: "plain",
  label: "ink",
  numeral: null,
  ...rest,
});

const INKS: Record<MarkerColorKey, MarkerInk> = {
  "role:root": spot("ink", { label: "paper" }),
  "role:chordTone": spot("yellow", { outline: "double" }),
  "role:scaleTone": spot("cyan"),
  "role:outside": spot("paper", { outline: "dashed" }),

  "finger:0": spot("paper", { outline: "heavy" }),
  "finger:1": spot("yellow", { numeral: "1" }),
  "finger:2": spot("cyan", { numeral: "2" }),
  "finger:3": spot("magenta", { numeral: "3" }),
  "finger:4": spot("green", { numeral: "4" }),

  "inversion:0": spot("yellow"),
  "inversion:1": spot("cyan", { pattern: "halftone" }),
  "inversion:2": spot("green", { pattern: "stripes" }),

  "shape:C": spot("yellow"),
  "shape:A": spot("cyan", { pattern: "halftone" }),
  "shape:G": spot("green", { pattern: "stripes" }),
  "shape:E": spot("paper", { pattern: "grid" }),
  "shape:D": spot("paper", { pattern: "half" }),
};

/** The ink for a marker colour key; total over `MarkerColorKey`. */
export function markerInk(key: MarkerColorKey): MarkerInk {
  return INKS[key];
}

const OVERLAY: Record<OverlayMembership, InkName> = { a: "cyan", b: "yellow", both: "green" };

/**
 * The fill for a marker's membership in a two-lens overlay: `a` one spot ink,
 * `b` the other, `both` what the two give overprinted. Not wired up yet:
 * `MarkerVM` does not carry the membership.
 */
export function overlayInk(membership: OverlayMembership): InkName {
  return OVERLAY[membership];
}
