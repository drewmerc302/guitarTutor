import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../../design";
import { usePlay } from "../../session";
import { Header, HeadActions } from "./Header";
import { LensRow } from "./LensRow";
import { ReportBody } from "./Sheets";

/**
 * On a wide window (CX-09), the column beside the tab: the song's details (title,
 * bar, key, tempo), the pattern on the neck and what the colors mean, and what
 * the import found when it found something. Nothing is only here: on a smaller
 * window the same facts stand on one slim line above the tab, the pattern and the
 * colors under the controls, and the import notes are behind the button. Its
 * content scrolls inside it past a height of its own, so that it never takes the
 * neck's height. When there is more of the notes below what can be seen, a button
 * at the foot says so and takes you on.
 */
export function Inspector({ onReport }: { onReport: () => void }): ReactNode {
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
    <aside className="play-inspector play-side" aria-label="Song details and fingering">
      <div ref={inner} className="play-inspector-inner">
        <Header column actions={false} onReport={onReport} />
        <LensRow />
        <HeadActions onReport={onReport} />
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
                  // Only the column scrolls, not the page under it.
                  root?.scrollBy({ top: top - room.top });
                  heading.current?.focus({ preventScroll: true });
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
