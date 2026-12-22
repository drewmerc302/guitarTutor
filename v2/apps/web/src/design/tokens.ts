import { multiply, screenTint, type Hex } from "./color";

/** The inks a marker can be printed in. */
export type InkName = "ink" | "cyan" | "yellow" | "magenta" | "green" | "paper";

const paper: Hex = "#e5e2da";
const ink: Hex = "#121212";
const cyan: Hex = "#22a7e0";
const yellow: Hex = "#ffd800";

/**
 * Design tokens of direction B, Overprint (04-ui-design.md section 4), for the
 * places that need values in code (SVG). `overprint.css` declares the same
 * values as custom properties; a test keeps the two equal. Light only.
 */
export const color: Record<InkName | "faded" | "quiet" | "tint", Hex> = {
  /** Newsprint, the ground of everything. */
  paper,
  ink,
  cyan,
  yellow,
  /** Used for the ring finger and nothing else. */
  magenta: "#e0338a",
  /** Not an ink: what cyan over yellow gives. */
  green: multiply(cyan, yellow),
  /** Ink at a 68% screen: the pattern just left, disabled text. Still readable as text. */
  faded: screenTint(ink, paper, 0.68),
  /** Ink at a 14% screen: inlays, the open column, hover. Never text. */
  quiet: screenTint(ink, paper, 0.14),
  /** Ink at a 7% screen: the fill of a field, which opens a list or takes typing (UX-01a). Never text. */
  tint: screenTint(ink, paper, 0.07),
};

/** Type scale in pixels. */
export const typeScale = [13, 15, 18, 24, 36, 56, 96] as const;

/** Spacing unit in pixels. */
export const spaceUnit = 4;

/** Rule weights in pixels. */
export const rule = { hair: 1, fine: 2, plain: 3, heavy: 5, block: 10 } as const;

export const font = {
  /** Headlines and numerals, 700 to 900. */
  display: '"Big Shoulders Display Variable", "Arial Narrow", sans-serif',
  /** Text, 400 to 700. */
  text: '"Zilla Slab", Georgia, serif',
} as const;

/** Smallest touch target in pixels. */
export const minTarget = 44;
