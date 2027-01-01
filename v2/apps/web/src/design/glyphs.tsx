import type { ReactNode } from "react";

/**
 * The small marks the kinds of control carry: the check of what is chosen,
 * Go's play, pause and stop, the arrow of a field and of a link, the
 * magnifier of a search, and the pin of a shape that stays. Drawn in the color of the text, never read out.
 */
export type GlyphName = "tick" | "play" | "pause" | "stop" | "arrow-down" | "arrow-right" | "search" | "bookmark" | "pin";

const PATHS: Record<GlyphName, { box: string; path: ReactNode }> = {
  tick: { box: "0 0 16 14", path: <path d="M1 7 L6 12 L15 1" fill="none" stroke="currentColor" strokeWidth="3" /> },
  play: { box: "0 0 14 16", path: <path d="M0 0 L14 8 L0 16 Z" fill="currentColor" /> },
  pause: { box: "0 0 14 16", path: <path d="M0 0 H5 V16 H0 Z M9 0 H14 V16 H9 Z" fill="currentColor" /> },
  stop: { box: "0 0 14 16", path: <path d="M0 1 H14 V15 H0 Z" fill="currentColor" /> },
  "arrow-down": { box: "0 0 14 9", path: <path d="M0 0 L14 0 L7 9 Z" fill="currentColor" /> },
  "arrow-right": { box: "0 0 18 12", path: <path d="M0 6 H15 M10 1 L16 6 L10 11" fill="none" stroke="currentColor" strokeWidth="2.5" /> },
  bookmark: { box: "0 0 12 16", path: <path d="M0 0 H12 V16 L6 11 L0 16 Z" fill="currentColor" /> },
  pin: { box: "0 0 16 20", path: <path d="M4 1.5h8M5 1.5v6L2.5 11h11L11 7.5v-6M8 11v7.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /> },
  search: {
    box: "0 0 16 16",
    path: (
      <>
        <circle cx="6.5" cy="6.5" r="5" fill="none" stroke="currentColor" strokeWidth="2.5" />
        <path d="M10.5 10.5 L15 15" stroke="currentColor" strokeWidth="3" />
      </>
    ),
  },
};

/** One glyph; `className` places it. */
export function Glyph({ name, className }: { name: GlyphName; className?: string }): ReactNode {
  const { box, path } = PATHS[name];
  return (
    <svg className={className === undefined ? "op-glyph" : `op-glyph ${className}`} viewBox={box} aria-hidden="true" focusable="false" data-glyph={name}>
      {path}
    </svg>
  );
}

/** The check that shows on a chosen choice or a toggle that is on; the stylesheet shows it only then. */
export function Tick(): ReactNode {
  return <Glyph name="tick" className="op-tick" />;
}
