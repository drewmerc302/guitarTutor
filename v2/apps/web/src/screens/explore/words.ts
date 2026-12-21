import type { MarkerColorKey, MarkerRole, OverlayMembership } from "@gt/contracts";
import type { DesignerState, ExploreState } from "../../session";

/** What the chord designer says about the notes put down. */
export function designerWords(_d: Pick<DesignerState, "notes" | "name" | "alternatives">): { headline: string; detail: string | null } {
  return { headline: "", detail: null };
}

/** What the position stepper says: a whole neck, no positions, one position, or one of several. */
export function positionWords(_p: ExploreState["position"]): { kind: "whole" | "none" | "one" | "many"; label: string; count: string | null } {
  return { kind: "none", label: "", count: null };
}

/** One line of the key under the neck: a swatch of the ink and what it means. */
export interface KeyItem {
  id: string;
  label: string;
  colorKey: MarkerColorKey;
  role: MarkerRole;
  /** In an overlay: which lens the ink stands for. */
  membership?: OverlayMembership;
}

/** What the markers on the neck mean, from the ones that are there. */
export function keyItems(_s: Pick<ExploreState, "markers" | "membership" | "overlay" | "detail">): KeyItem[] {
  return [];
}
