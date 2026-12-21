import type { Hex } from "./color";

/** The inks a marker can be printed in. */
export type InkName = "ink" | "cyan" | "yellow" | "magenta" | "green" | "paper";

/**
 * Design tokens of direction B, Overprint (04-ui-design.md section 4), for the
 * places that need values in code (SVG). `overprint.css` declares the same
 * values as custom properties; a test keeps the two equal. Light only.
 */
export const color: Record<InkName | "faded" | "quiet", Hex> = {
  paper: "#000000",
  ink: "#000000",
  cyan: "#000000",
  yellow: "#000000",
  magenta: "#000000",
  green: "#000000",
  faded: "#000000",
  quiet: "#000000",
};

/** Type scale in pixels. */
export const typeScale: readonly number[] = [];

/** Spacing unit in pixels. */
export const spaceUnit: number = 0;

/** Rule weights in pixels. */
export const rule = { hair: 0, fine: 0, plain: 0, heavy: 0, block: 0 };

export const font = { display: "", text: "" };

/** Smallest touch target in pixels. */
export const minTarget: number = 0;
