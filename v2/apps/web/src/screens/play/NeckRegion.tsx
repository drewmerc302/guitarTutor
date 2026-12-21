import type { CSSProperties, ReactNode } from "react";
import { NeckView, neckSize } from "../../neck";
import { usePlay, usePlayFrame } from "../../session";
import { useMeasure } from "./measure";
import { leastHeight, neckHeight, uprightLeast, uprightLength } from "./neckHeight";

/**
 * The neck. Lying down it asks for the height the shape of a fretboard gives
 * its width, and gives way down to the least its markers need where the window
 * is short; the screen gives what is left over to the tab, so that there is no
 * empty paper under it. It reads the frame: this and the ribbon are what is
 * drawn again for every frame.
 */
export function NeckRegion(): ReactNode {
  const [ref, room] = useMeasure<HTMLDivElement>({ width: 1180, height: 380 });
  const frame = usePlayFrame((f) => f);
  const stage = usePlay((s) => s.stage);
  if (frame === null) return <div ref={ref} className="play-neck" />;
  const lying = frame.neck.orientation === "horizontal";
  // What it asks for does not depend on its own height, only on its width: the height is the same for the whole piece.
  // Upright on Play (not in Stage, where the neck takes what the tab leaves): as long as 10 frets need for their markers.
  const fixed = !lying && !stage;
  const length = fixed ? uprightLength() : 0;
  const asks: CSSProperties | undefined = lying ? { maxHeight: neckHeight(frame.neck, room.width, Number.MAX_SAFE_INTEGER, stage), minHeight: leastHeight(frame.neck.strings) } : fixed ? { height: length } : undefined;
  const drawn = neckSize(frame.neck, room.width);
  // Upright, the strings are spread across the width (no closer than a marker needs) and the frets are as long as a marker needs: the same length for the whole piece.
  const size = fixed ? { width: Math.max(room.width, uprightLeast(frame.neck.strings)), height: length } : { width: drawn.width, height: neckHeight(frame.neck, room.width, room.height, stage) };
  // A window too narrow for the frets to stay readable scrolls sideways instead of shrinking the markers.
  const wide = size.width > room.width;
  return (
    <div ref={ref} className="play-neck" data-lying={lying ? "" : undefined} style={asks}>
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
