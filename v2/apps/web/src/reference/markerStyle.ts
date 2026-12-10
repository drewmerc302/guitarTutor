import type { MarkerKind, MarkerShape, MarkerTier } from "@gt/contracts";

// Stub: replaced by the real marker styles in the feature commit.
const todo = (): never => {
  throw new Error("not implemented");
};

export interface MarkerStyle {
  grey: boolean;
  fill: "solid" | "faint" | "none";
  outline: "solid" | "dashed" | "dotted" | "double" | "none";
  weight: number;
  scale: number;
  opacity: number;
}

export const markerStyle: (kind: MarkerKind, tier: MarkerTier | undefined, shape: MarkerShape) => MarkerStyle = todo;
export const styleSignature: (style: MarkerStyle) => string = todo;
