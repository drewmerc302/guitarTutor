import type { MarkerColorKey, MarkerKind, MarkerRole, MarkerShape, MarkerTier, OverlayMembership } from "@gt/contracts";
import { color, markerInk, overlayInk, rule, type Hex, type InkPattern } from "../design";

/** Explore prints the lens in color; Play prints it in ink only, so color means "sounding now". */
export type NeckMode = "explore" | "play";

/** How a marker is printed. Everything that tells two markers apart apart from color is in here too. */
export interface MarkerLook {
  /** Fill of the opaque disc under the label. */
  ground: Hex;
  pattern: InkPattern;
  edge: Hex;
  edgeWidth: number;
  dash: "none" | "dashed" | "dotted";
  /** A second ring round the outline, outside the disc so that it never touches the label. */
  double: boolean;
  /** The color of that ring; the edge's own where it is left out. In ink wherever the ring is a cue that must not depend on color. */
  ring?: Hex;
  /** An empty ring of the sounding size around the disc: where the next note lands. */
  landing: boolean;
  /** The second print, out of register behind the disc; null for everything that is not sounding. */
  plate: Hex | null;
  size: "active" | "context" | "small" | "dot";
  label: Hex;
  /** Finger numeral printed beside the marker, or null. */
  numeral: string | null;
}

export interface LookInput {
  kind: MarkerKind;
  tier: MarkerTier | undefined;
  shape: MarkerShape;
  role: MarkerRole;
  colorKey: MarkerColorKey;
  /** In an overlay: which of the two lenses the marker belongs to, `a` the first, `b` the one laid over it. */
  membership?: OverlayMembership | null | undefined;
  /** Explore: a note of the next position only, printed as a plain ring; `small`, a color note of a blues box. */
  plain?: boolean | "small" | undefined;
}

/** Two lenses on one neck: which marker belongs to which, by `MarkerVM.key`, and what the lenses are called. */
export interface NeckOverlay {
  membership: Readonly<Record<string, OverlayMembership>>;
  names: { a: string; b: string };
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

/**
 * A note of two lenses laid over each other: cyan for the first, yellow for
 * the second, green (what the two inks make) where it is in both. Every ink is
 * flat, so that nothing is printed over the label. The ring says the same
 * without color, outside the label: one ring, two rings, a heavy edge and two
 * rings. The root stays solid ink and carries the ink in its ring.
 */
export function overlayLook(membership: OverlayMembership, role: MarkerRole): MarkerLook {
  const ink = color[overlayInk(membership)];
  const root = role === "root";
  return {
    ...PLAIN,
    ground: root ? color.ink : ink,
    label: root ? color.paper : color.ink,
    edge: root ? ink : color.ink,
    edgeWidth: membership === "both" ? rule.heavy : rule.plain,
    double: membership !== "a",
    // The ring of the second pattern is ink on every note of it: the root, whose edge is the lens ink, is told apart by more than that edge.
    ring: color.ink,
  };
}

export function markerLook(marker: LookInput, mode: NeckMode): MarkerLook {
  const { kind, tier, shape, role, colorKey, membership } = marker;
  if (kind === "context" && (marker.plain === true || marker.plain === "small")) return marker.plain === true ? PLAIN : { ...PLAIN, size: "small" };
  switch (kind) {
    case "active": {
      const look = inColour(colorKey);
      // A root sounding by role is ink over yellow; an open or outside note, which has no ink of its own, is paper over ink.
      const plate = look.ground === color.ink ? color.yellow : look.ground === color.paper ? color.ink : look.ground;
      return { ...look, edgeWidth: rule.heavy, plate, size: "active" };
    }
    case "context":
      if (tier === "dimmed") {
        return { ...PLAIN, edge: color.faded, label: color.faded, dash: "dotted", double: role === "root", size: "small", edgeWidth: rule.fine };
      }
      if (mode !== "explore") return { ...PLAIN, ...reversed(role) };
      return membership === undefined || membership === null ? inColour(colorKey) : overlayLook(membership, role);
    case "visiting":
      return { ...PLAIN, dash: "dashed" };
    case "upcoming":
      return shape === "dot" ? { ...PLAIN, ground: color.ink, label: color.paper, size: "dot" } : { ...PLAIN, ...reversed(role), landing: true, numeral: markerInk(colorKey).numeral };
    case "bend-origin":
      return { ...PLAIN, edgeWidth: rule.heavy, size: "small" };
    case "bend-ghost":
      return { ...PLAIN, edgeWidth: rule.heavy, dash: "dotted" };
  }
}
