import type { ReactNode } from "react";
import { NeckView, neckSize } from "../../neck";
import { usePlayFrame } from "../../session";
import { useMeasure } from "./measure";

/** Smallest neck in pixels across the strings: below it a marker would have to shrink. */
const LEAST_HEIGHT = 280;

/**
 * The neck, as large as the room the screen leaves it. It reads the frame:
 * this and the ribbon are what is drawn again for every frame.
 */
export function NeckRegion(): ReactNode {
  const [ref, room] = useMeasure<HTMLDivElement>({ width: 1180, height: 380 });
  const frame = usePlayFrame((f) => f);
  if (frame === null) return <div ref={ref} className="play-neck" />;
  const drawn = neckSize(frame.neck, room.width);
  const size = { width: drawn.width, height: Math.max(LEAST_HEIGHT, room.height) };
  // A window too narrow for the frets to stay readable scrolls sideways instead of shrinking the markers.
  const wide = size.width > room.width;
  return (
    <div ref={ref} className="play-neck">
      <div
        className="play-neck-scroll"
        {...(wide ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}
      >
        <NeckView
          neck={frame.neck}
          markers={frame.markers}
          strings={frame.strings}
          size={size}
          title={frame.title}
          mode="play"
          nowMs={frame.nowMs}
          cut={frame.cut}
          bends={frame.bends}
          vibrato={frame.vibrato}
        />
      </div>
    </div>
  );
}
