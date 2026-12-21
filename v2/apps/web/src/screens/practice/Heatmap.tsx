import type { HeatmapCell } from "@gt/contracts";
import type { ReactNode } from "react";

export interface HeatmapProps {
  /** Every day of the span, oldest first, the last one today. */
  cells: readonly HeatmapCell[];
}

/** Not built yet. */
export function Heatmap({ cells }: HeatmapProps): ReactNode {
  void cells;
  return null;
}
