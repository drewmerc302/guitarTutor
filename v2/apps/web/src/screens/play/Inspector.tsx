import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../design";
import { usePlay } from "../../session";
import { LensRow } from "./LensRow";
import { ReportBody } from "./Sheets";

/**
 * On a desk, beside the tab: the pattern on the neck and what the colors mean,
 * and what the import found when it found something. Nothing is only here: on
 * a smaller window the same row stands over the neck, and the import notes are
 * behind the button in the header. Its content scrolls inside it, so that it
 * never makes the row of the tab taller. When there is more of the notes below what can be
 * seen, a button at the foot says so and takes you on.
 */
export function Inspector(): ReactNode {
  const warnings = usePlay((s) => s.warningCount);
  const inner = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);
  useEffect(() => {
    const root = inner.current;
    const target = end.current;
    if (root === null || target === null || typeof IntersectionObserver === "undefined") return undefined;
    // The end of what the inspector holds: while it is out of sight there is more to scroll to.
    const seen = new IntersectionObserver((entries) => setBelow(entries.some((e) => !e.isIntersecting)), { root });
    seen.observe(target);
    return () => seen.disconnect();
  }, [warnings > 0]);
  return (
    <aside className="play-inspector" aria-label="Inspector">
      <div ref={inner} className="play-inspector-inner">
        <LensRow />
        {warnings > 0 ? (
          <section className="play-inspector-report" aria-labelledby="play-inspector-report">
            <h2 ref={heading} id="play-inspector-report" className="play-inspector-heading" tabIndex={-1}>
              Import notes
            </h2>
            <ReportBody />
          </section>
        ) : null}
        <div ref={end} aria-hidden="true" className="play-inspector-end" />
        {below && warnings > 0 ? (
          <div className="play-inspector-more">
            <Button
              onClick={() => {
                const root = inner.current;
                const top = heading.current?.getBoundingClientRect().top ?? 0;
                const room = root?.getBoundingClientRect();
                // The notes are not yet at the top: take them there; otherwise go on by most of a page.
                if (room !== undefined && top > room.top + 48) {
                  heading.current?.scrollIntoView({ block: "start" });
                  heading.current?.focus();
                } else root?.scrollBy({ top: (root.clientHeight * 4) / 5 });
              }}
            >
              {`${String(warnings)} import ${warnings === 1 ? "note" : "notes"}, more below`}
            </Button>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
