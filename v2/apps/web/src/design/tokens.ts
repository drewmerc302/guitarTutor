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
export const color: Record<InkName | "faded" | "quiet" | "hover" | "tint", Hex> = {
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
  /** Ink at a 14% screen: inlays, the open column, the position's outline. Never text. */
  quiet: screenTint(ink, paper, 0.14),
  /** Ink at an 11% screen: a control under the pointer. Faded text on it still reads (4.6, a11y finding 4). Never text. */
  hover: screenTint(ink, paper, 0.11),
  /** Ink at a 7% screen: the fill of a field, which opens a list or takes typing (UX-01a). Never text. */
  tint: screenTint(ink, paper, 0.07),
};

/**
 * Palette D, amp tolex (04 section 3.2, DX-03, ledger J81): the color of the chrome's surfaces. The play area stays
 * paper, and the neck's colors, marker kinds, rings and finger colors never change. `overprint.css` declares the same
 * values as `--op-bar`, `--op-bar-ink` and so on; a test keeps the two equal.
 */
export const palette = {
  /** The top bar: charcoal. */
  bar: "#1e1c1a",
  /** Its lettering: cream. */
  barInk: "#efe4cc",
  /** The 3 px bar under the current place: tan. */
  barMark: "#d8c49a",
  /** The rail. */
  railBg: "#2e2b28",
  railInk: "#efe4cc",
  railHead: "#d8c49a",
  railFaded: "#bdb3a0",
  railRule: "#d8c49a",
  /** Section headers on paper: oxblood. */
  head: "#8e1c16",
  /** A chosen choice: ink, with cream lettering; on the rail it has a tan edge. */
  on: "#121212",
  onInk: "#efe4cc",
  onEdge: "#d8c49a",
  /** Go: red with white lettering, never yellow (DX-04). */
  go: "#b3261e",
  goInk: "#ffffff",
} as const satisfies Record<string, Hex>;

/** Type scale in pixels. */
export const typeScale = [13, 15, 18, 24, 36, 56, 96] as const;

/** Spacing unit in pixels. */
export const spaceUnit = 4;

/** Rule weights in pixels. */
export const rule = { hair: 1, edge: 1.5, fine: 2, plain: 3, heavy: 5, block: 10 } as const;

export const font = {
  /** Headlines and numerals, 700 to 900. */
  display: '"Big Shoulders Display Variable", "Arial Narrow", sans-serif',
  /** Text, 400 to 700. */
  text: '"Zilla Slab", Georgia, serif',
} as const;

/** Smallest touch target in pixels: a control on touch (DX-02). With a mouse controls are 32 px tall (`DENSITY` in density.ts). */
export const minTarget = 44;
