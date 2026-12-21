import type { StrumGridVM } from "@gt/contracts";
import type { ReactNode } from "react";

/**
 * A strumming pattern, one slot per stroke of the hand: a solid arrow strikes
 * the strings, a hollow dashed one swings past them. The slot being played
 * stands on yellow with a rule under it.
 */
export interface StrumGridProps {
  vm: StrumGridVM;
  /** Pixels across; slots share it, but never go below 44. Left out, 60 a slot. */
  width?: number;
  /** Accessible name. */
  title?: string;
}

export const StrumGrid: (props: StrumGridProps) => ReactNode = () => null;
