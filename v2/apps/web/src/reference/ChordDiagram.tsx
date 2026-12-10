import type { ChordDiagramVM } from "@gt/contracts";
import type { Size } from "./geometry";

// Stub: replaced by the real renderer in the feature commit.
export interface ChordDiagramProps {
  vm: ChordDiagramVM;
  size?: Size;
}

export const ChordDiagram: (props: ChordDiagramProps) => never = () => {
  throw new Error("ChordDiagram: not implemented");
};
