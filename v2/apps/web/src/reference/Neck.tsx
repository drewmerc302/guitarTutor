import type { MarkerVM, NeckVM, StringVM } from "@gt/contracts";
import type { Size } from "./geometry";

// Stub: replaced by the real renderer in the feature commit.
export interface NeckProps {
  neck: NeckVM;
  markers: readonly MarkerVM[];
  strings: readonly StringVM[];
  size: Size;
  title: string;
}

export const Neck: (props: NeckProps) => never = () => {
  throw new Error("Neck: not implemented");
};
