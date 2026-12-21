import type { ReactNode } from "react";

export interface SheetProps {
  open: boolean;
  /** Asked for by the close button, Escape and a press beside the sheet. The sheet closes when `open` turns false. */
  onClose(): void;
  title: string;
  /** The edge it comes from. */
  from?: "side" | "bottom";
  children: ReactNode;
}

export const Sheet: (props: SheetProps) => ReactNode = () => null;
