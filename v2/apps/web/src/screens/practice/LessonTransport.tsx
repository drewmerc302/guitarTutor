import type { ReactNode } from "react";
import { StartStop, Tempo } from "./Transport";

/** Start and the tempo: all of the transport there is here. The click and the count-in are always on. */
export function LessonTransport(): ReactNode {
  return (
    <section className="practice-transport" aria-label="Transport" data-part="transport">
      <StartStop />
      <Tempo steps />
    </section>
  );
}
