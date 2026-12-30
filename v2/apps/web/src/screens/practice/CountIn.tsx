import type { ReactNode } from "react";
import { useScale } from "../../design";
import { usePracticeBeat } from "../../session";

/** The count of the count-in, large, over the place where the first note or strum comes: `at` pixels from the left, before the UI scale. Nothing when there is none. */
export function CountIn({ at }: { readonly at: number }): ReactNode {
  const count = usePracticeBeat((b) => b.counting);
  const scale = useScale();
  if (count === null) return null;
  return (
    <p className="practice-count" data-part="count-in" data-live="" aria-hidden="true" style={{ left: Math.round(at * scale) }}>
      {count}
    </p>
  );
}
