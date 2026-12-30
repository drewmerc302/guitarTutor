import type { Paint } from "./theme";

/** The inks a marker can be printed in. */
export type InkName = "ink" | "cyan" | "yellow" | "green" | "paper" | "finger1" | "finger2" | "finger3" | "finger4";

/**
 * The colors for the places that need them in code (SVG). Each stands for the value of the look in use (themes.ts), so
 * a drawing follows a change of look without being drawn again. The names are those of the poster look: yellow is a
 * chord note, cyan a scale note, green the third of a set of shapes.
 */
export const color = {
  paper: "var(--op-paper)",
  ink: "var(--op-ink)",
  cyan: "var(--op-cyan)",
  yellow: "var(--op-yellow)",
  green: "var(--op-green)",
  finger1: "var(--op-finger1)",
  finger2: "var(--op-finger2)",
  finger3: "var(--op-finger3)",
  finger4: "var(--op-finger4)",
  /** What is playing now. */
  now: "var(--op-now)",
  faded: "var(--op-faded)",
  quiet: "var(--op-quiet)",
  go: "var(--op-go)",
} as const satisfies Record<string, Paint>;

/** Type scale in pixels. */
export const typeScale = [13, 15, 18, 24, 36, 56, 96] as const;

/** Spacing unit in pixels. */
export const spaceUnit = 4;

export const font = {
  /** Headlines and numerals, 700 to 900. */
  display: "var(--op-font-display)",
  /** Text, 400 to 700. */
  text: "var(--op-font-text)",
} as const;

/** Smallest touch target in pixels: a control on touch (DX-02). With a mouse controls are 32 px tall (`DENSITY` in density.ts). */
export const minTarget = 44;
