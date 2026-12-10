import type { TabRibbonVM } from "@gt/contracts";
import type { Size } from "./geometry";

// Stub: replaced by the real renderer in the feature commit.
export interface TabRibbonProps {
  ribbon: TabRibbonVM;
  size: Size;
  title?: string;
}

export const TabRibbon: (props: TabRibbonProps) => never = () => {
  throw new Error("TabRibbon: not implemented");
};
