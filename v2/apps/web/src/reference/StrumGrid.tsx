import type { StrumGridVM } from "@gt/contracts";
import type { Size } from "./geometry";

// Stub: replaced by the real renderer in the feature commit.
export interface StrumGridProps {
  vm: StrumGridVM;
  size?: Size;
}

export const StrumGrid: (props: StrumGridProps) => never = () => {
  throw new Error("StrumGrid: not implemented");
};
