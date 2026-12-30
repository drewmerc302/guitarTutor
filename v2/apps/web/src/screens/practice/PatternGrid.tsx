import type { StrumGridVM } from "@gt/contracts";
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { StrumGrid } from "../../parts";
import { usePractice, usePracticeBeat } from "../../session";
import { CountIn } from "./CountIn";
import { useWidth } from "./useWidth";

/** How much smaller it is drawn where it is one part of a page. */
const LOW = 1.4;
/** The same in a window under 900 px tall, where the neck under it needs the height; the boxes of the chords are lower there too (practice.css). */
const LOWER = 1.75;
const LOW_WINDOW = "(max-height: 899px)";

const follow = (changed: () => void): (() => void) => {
  const query = window.matchMedia(LOW_WINDOW);
  query.addEventListener("change", changed);
  return () => query.removeEventListener("change", changed);
};

/** The strumming pattern of the page as arrows, with the slot that sounds. `low` leaves the height to what is round it, `short` takes some off the arrows besides. */
export function PatternGrid({ low = false, short = false }: { readonly low?: boolean; readonly short?: boolean }): ReactNode {
  const grid = usePractice((s) => s.strumming.grid);
  const [host, width] = useWidth<HTMLDivElement>();
  const lowWindow = useSyncExternalStore(follow, () => window.matchMedia(LOW_WINDOW).matches, () => false);
  return (
    <div ref={host} className="practice-grid" data-part="pattern-grid" data-low={low ? "" : undefined}>
      {grid.slots.length > 0 ? <LiveGrid grid={grid} width={low ? Math.floor(width * (lowWindow ? LOWER : LOW)) : width} short={short} /> : null}
      <CountIn at={24} />
    </div>
  );
}

/** The grid itself. It is the one part of the strumming that moves with the strokes. */
function LiveGrid({ grid, width, short }: { readonly grid: StrumGridVM; readonly width: number; readonly short: boolean }): ReactNode {
  const slot = usePracticeBeat((b) => b.strumSlot);
  const vm = useMemo(() => ({ ...grid, current: slot }), [grid, slot]);
  return <StrumGrid vm={vm} width={width} short={short} />;
}
