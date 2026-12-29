import type { MarkerColorKey, MarkerKind, MarkerRole, MarkerShape, MarkerTier } from "@gt/contracts";
import { color, markerInk, rule, type Color, type InkPattern } from "../design";

/** Explore prints the lens in color; Play prints it in ink only, so color means "sounding now". */
export type NeckMode = "explore" | "play";

/** How a marker is printed. Everything that tells two markers apart apart from color is in here too. */
export interface MarkerLook {
  /** Fill of the opaque disc under the label. */
  ground: Color;
  pattern: InkPattern;
  edge: Color;
  edgeWidth: number;
  dash: "none" | "dashed" | "dotted";
  /** A second ring round the outline, outside the disc so that it never touches the label. */
  double: boolean;
  /** An empty ring of the sounding size around the disc: where the next note lands. */
  landing: boolean;
  /** The second print, out of register behind the disc; null for everything that is not sounding. */
  plate: Color | null;
  size: "active" | "context" | "small" | "dot";
  label: Color;
  /** Finger numeral printed beside the marker, or null. */
  numeral: string | null;
}

export interface LookInput {
  kind: MarkerKind;
  tier: MarkerTier | undefined;
  shape: MarkerShape;
  role: MarkerRole;
  colorKey: MarkerColorKey;
  /** Explore: a note of the next position only, printed as a plain ring; `small`, a color note of a blues box. */
  plain?: boolean | "small" | undefined;
}

/** Ink on paper, the plain context disc; the others are written as differences from it. */
const PLAIN: MarkerLook = {
  ground: color.paper,
  pattern: "solid",
  edge: color.ink,
  edgeWidth: rule.plain,
  dash: "none",
  double: false,
  landing: false,
  plate: null,
  size: "context",
  label: color.ink,
  numeral: null,
};

/** The root is printed solid with its label reversed out. */
const reversed = (role: MarkerRole): Partial<MarkerLook> => (role === "root" ? { ground: color.ink, label: color.paper } : {});

/** The look the color key asks for, in color. */
function inColour(key: MarkerColorKey): MarkerLook {
  const ink = markerInk(key);
  return {
    ...PLAIN,
    ground: color[ink.fill],
    pattern: ink.pattern,
    edgeWidth: ink.outline === "heavy" ? rule.heavy : rule.plain,
    dash: ink.outline === "dashed" ? "dashed" : "none",
    double: ink.outline === "double",
    label: color[ink.label],
    numeral: ink.numeral,
  };
}

/** An ink that says which shape or which key a note belongs to: it stays on the neck while the notes light. */
const groups = (key: MarkerColorKey): boolean => key.startsWith("inversion:");

export function markerLook(marker: LookInput, mode: NeckMode): MarkerLook {
  const { kind, tier, shape, role, colorKey } = marker;
  if (kind === "context" && (marker.plain === true || marker.plain === "small")) return marker.plain === true ? PLAIN : { ...PLAIN, size: "small" };
  switch (kind) {
    case "active": {
      const look = inColour(colorKey);
      // A root sounding by role is ink over yellow; an open or outside note, which has no ink of its own, is paper over ink.
      const plate = look.ground === color.ink ? color.now : look.ground === color.paper ? color.ink : look.ground;
      return { ...look, edgeWidth: rule.heavy, plate, size: "active" };
    }
    case "context":
      if (tier === "dimmed") {
        return { ...PLAIN, edge: color.faded, label: color.faded, dash: "dotted", double: role === "root", size: "small", edgeWidth: rule.fine };
      }
      if (mode !== "explore" && !groups(colorKey)) return { ...PLAIN, ...reversed(role) };
      return inColour(colorKey);
    case "visiting":
      // Dimmed, it is not to be played yet: the chord about to come, thin and faded beside the one of now.
      return tier === "dimmed" ? { ...PLAIN, edge: color.faded, label: color.faded, edgeWidth: rule.edge, dash: "dashed", size: "small" } : { ...PLAIN, dash: "dashed" };
    case "upcoming":
      return shape === "dot" ? { ...PLAIN, ground: color.ink, label: color.paper, size: "dot" } : { ...(groups(colorKey) ? inColour(colorKey) : { ...PLAIN, ...reversed(role) }), landing: true, numeral: markerInk(colorKey).numeral };
    case "bend-origin":
      return { ...PLAIN, edgeWidth: rule.heavy, size: "small" };
    case "bend-ghost":
      return { ...PLAIN, edgeWidth: rule.heavy, dash: "dotted" };
  }
}
