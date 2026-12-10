import type { MarkerColorKey, ToneRole } from "@gt/contracts";

/*
 * HARNESS-ONLY DEBUG PALETTE. These colours exist so the reference renderers
 * are legible and so the owner can compare colour-by-finger with colour-by-role
 * at Gate H. They are not the design palette (04-ui-design.md owns that) and
 * nothing here should be carried into the product UI.
 *
 * The role keys are dark, saturated hues; the finger keys are light, warm-to-
 * cool tints. No colour is shared between the two families, so switching
 * `colorBy` between `role` and `finger` visibly changes every marker.
 * Information is never carried by colour alone: marker kind, tier and shape are
 * drawn as well (markerStyle.ts).
 */
const PALETTE: Record<MarkerColorKey, string> = {
  "role:root": "#c62828",
  "role:chordTone": "#1565c0",
  "role:scaleTone": "#2e7d32",
  "role:outside": "#6a1b9a",

  "finger:0": "#ffffff",
  "finger:1": "#fdd835",
  "finger:2": "#26c6da",
  "finger:3": "#ff9800",
  "finger:4": "#f48fb1",

  "inversion:0": "#00897b",
  "inversion:1": "#ad1457",
  "inversion:2": "#5d4037",

  "shape:C": "#3949ab",
  "shape:A": "#8bc34a",
  "shape:G": "#ffb300",
  "shape:E": "#00838f",
  "shape:D": "#d84315",
};

/** Colours for context that is out of the lens (dimmed, visiting, rest-of-bar dots). */
export const GREY = { fill: "#bdbdbd", stroke: "#757575", text: "#424242" } as const;

/** Chord-diagram dot colours by tone role (harness-only, like the palette above). */
const TONE_ROLES: Record<ToneRole, string> = {
  root: "#c62828",
  third: "#1565c0",
  fifth: "#2e7d32",
  seventh: "#6a1b9a",
  extension: "#ef6c00",
  doubling: "#546e7a",
};

/** The fill for a marker colour key. */
export function colorFor(key: MarkerColorKey): string {
  return PALETTE[key];
}

/** The fill for a chord-diagram dot by tone role. */
export function toneRoleColor(role: ToneRole): string {
  return TONE_ROLES[role];
}

function channel(hex: string, at: number): number {
  const v = parseInt(hex.slice(at, at + 2), 16) / 255;
  return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of `#rrggbb`. */
function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

/** Black or white, whichever reads better on `fill` (always at least 4.5:1). */
export function textColorOn(fill: string): "#000000" | "#ffffff" {
  const l = luminance(fill);
  // Contrast against black is (l + 0.05) / 0.05, against white 1.05 / (l + 0.05).
  return (l + 0.05) / 0.05 >= 1.05 / (l + 0.05) ? "#000000" : "#ffffff";
}
