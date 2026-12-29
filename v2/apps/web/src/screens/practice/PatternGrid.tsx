import type { StrumGridVM } from "@gt/contracts";
import { useMemo, type ReactNode } from "react";
import { StrumGrid } from "../../parts";
import { usePractice, usePracticeBeat } from "../../session";
import { useWidth } from "./useWidth";

/** The strumming pattern of the page as arrows, with the slot that sounds. */
export function PatternGrid(): ReactNode {
  const grid = usePractice((s) => s.strumming.grid);
  const [host, width] = useWidth<HTMLDivElement>();
  return (
    <div ref={host} className="practice-grid" data-part="pattern-grid">
      {grid.slots.length > 0 ? <LiveGrid grid={grid} width={width} /> : null}
    </div>
  );
}

/** The grid itself. It is the one part of the strumming that moves with the strokes. */
function LiveGrid({ grid, width }: { readonly grid: StrumGridVM; readonly width: number }): ReactNode {
  const slot = usePracticeBeat((b) => b.strumSlot);
  const vm = useMemo(() => ({ ...grid, current: slot }), [grid, slot]);
  return <StrumGrid vm={vm} width={width} />;
}
