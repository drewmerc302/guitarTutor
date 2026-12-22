import type { ReactNode } from "react";
import { usePlay } from "../../session";
import { LensRow } from "./LensRow";
import { ReportBody } from "./Sheets";

/**
 * On a desk, beside the tab: the pattern on the neck and what the colours mean,
 * and what the import found when it found something. Nothing is only here: on
 * a smaller window the same row stands over the neck, and the import notes are
 * behind the button in the header. Its content scrolls inside it, so that it
 * never makes the row of the tab taller.
 */
export function Inspector(): ReactNode {
  const warnings = usePlay((s) => s.warningCount);
  return (
    <aside className="play-inspector" aria-label="Inspector">
      <div className="play-inspector-inner">
        <LensRow />
        {warnings > 0 ? (
          <section className="play-inspector-report" aria-labelledby="play-inspector-report">
            <h2 id="play-inspector-report" className="play-inspector-heading">
              Import notes
            </h2>
            <ReportBody />
          </section>
        ) : null}
      </div>
    </aside>
  );
}
