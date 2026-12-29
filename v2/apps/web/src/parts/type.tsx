import type { ReactNode } from "react";
import { color, font, type Color } from "../design";

/** Rounds to two decimals, so that drawings are short and stable; never -0. */
export function round(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

export interface WoodProps {
  part?: string;
  x: number;
  y: number;
  px: number;
  fill?: Color;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  /** Clears this many pixels of paper round the letters. */
  clear?: number;
  children: string;
}

/**
 * Text in wood type inside a drawing, its capitals centered on `y`. Hidden from
 * assistive technology: what it is part of has a name of its own.
 */
export function Wood({ part, x, y, px, fill = color.ink, weight = 800, anchor = "middle", clear, children }: WoodProps): ReactNode {
  return (
    <text
      data-part={part}
      aria-hidden="true"
      x={round(x)}
      y={round(y)}
      dy="0.4em"
      textAnchor={anchor}
      fontFamily={font.display}
      fontSize={px}
      fontWeight={weight}
      fill={fill}
      {...(clear === undefined ? {} : { stroke: color.paper, strokeWidth: 2 * clear, strokeLinejoin: "round", paintOrder: "stroke" })}
    >
      {children}
    </text>
  );
}
