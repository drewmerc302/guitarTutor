import type { ReactNode } from "react";

export interface FingerLegendProps {
  /** True when the fingering was worked out by the app instead of coming with the piece. */
  suggested?: boolean;
}

export const FingerLegend: (props: FingerLegendProps) => ReactNode = () => null;
