import type { ChordDiagramVM } from "@gt/contracts";
import type { ReactNode } from "react";
import type { NeckMode } from "../neck";

/**
 * A chord diagram: strings upright, the lowest on the left, the nut on top. Its
 * accessible name says the whole shape, string by string.
 */
export interface ChordDiagramProps {
  vm: ChordDiagramVM;
  size?: "small" | "large";
  /** As on the neck: Explore prints chord tones in colour, Play prints in ink only. The root is solid ink in both. */
  mode?: NeckMode;
  /** Leaves out the name and "n of N", where they are set beside the diagram. The accessible name keeps them. */
  bare?: boolean;
}

export const ChordDiagram: (props: ChordDiagramProps) => ReactNode = () => null;
