import type { MarkerColorKey, MarkerKind, MarkerRole, MarkerShape, MarkerTier } from "@gt/contracts";
import type { Hex, InkPattern } from "../design";

/** Explore prints the lens in colour; Play prints it in ink only, so colour means "sounding now". */
export type NeckMode = "explore" | "play";

/** How a marker is printed. Everything that tells two markers apart apart from colour is in here too. */
export interface MarkerLook {
  /** Fill of the opaque disc under the label. */
  ground: Hex;
  pattern: InkPattern;
  edge: Hex;
  edgeWidth: number;
  dash: "none" | "dashed" | "dotted";
  /** A second ring inside the outline. */
  double: boolean;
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
}

export function markerLook(marker: LookInput, mode: NeckMode): MarkerLook {
  throw new Error(`not implemented: ${marker.kind} ${mode}`);
}
