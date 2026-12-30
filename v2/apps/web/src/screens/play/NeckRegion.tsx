import { useEffect, type CSSProperties, type ReactNode } from "react";
import { useScale } from "../../design";
import { NeckView, leastHeight, neckHeight, neckSize, uprightLeast, uprightLength } from "../../neck";
import { playFrets } from "./shape";
import { useCommands, usePlay, usePlayFrame } from "../../session";
import { useMeasure } from "./measure";

/** Pixels an upright neck leaves beside its first string, so that the rings of a note sounding there do not run to the side of the window. */
const RING_ROOM = 8;

/**
 * The neck. Lying down it asks for the height the shape of a fretboard gives
 * its width, and gives way down to the least its markers need where the window
 * is short; the screen gives what is left over to the tab, so that there is no
 * empty paper under it. The drawing is worked out in the pixels of a window at the UI scale 1 and shown S times larger (CX-09). It reads the frame: this and the ribbon are what is
 * drawn again for every frame.
 */
export function NeckRegion({ height }: { height?: number } = {}): ReactNode {
  const [ref, measured] = useMeasure<HTMLDivElement>({ width: 1180, height: 380 });
  const scale = useScale();
  const room = { width: Math.floor(measured.width / scale), height: Math.floor(measured.height / scale) };
  const px = (v: number): number => Math.round(v * scale);
  const frame = usePlayFrame((f) => f);
  const stage = usePlay((s) => s.stage);
  const { play } = useCommands();
  // A wider window shows more of the neck, not longer frets (CX-09): the session widens the camera's window to what this width holds, the whole neck where it fits (DX-09, J82). Lying, and not in Stage, which keeps the camera's own.
  const lyingDown = frame === null || frame.neck.orientation === "horizontal";
  const wanted = stage || !lyingDown ? 0 : playFrets(room.width);
  useEffect(() => {
    play.setFrets(wanted);
  }, [play, wanted]);
  if (frame === null) return <div ref={ref} className="play-neck" />;
  const lying = frame.neck.orientation === "horizontal";
  // What it asks for does not depend on its own height, only on its width: the height is the same for the whole piece.
  // Upright on Play (not in Stage, where the neck takes what the tab leaves): as long as 10 frets need for their markers.
  const fixed = !lying && !stage;
  const length = fixed ? uprightLength() : 0;
  const given = height !== undefined;
  const asks: CSSProperties | undefined = given ? { height, flex: "none", minHeight: 0, maxHeight: "none" } : lying ? { maxHeight: px(neckHeight(frame.neck, room.width, Number.MAX_SAFE_INTEGER, stage)), minHeight: px(leastHeight(frame.neck.strings)) } : fixed ? { height: px(length) } : undefined;
  const drawn = neckSize(frame.neck, room.width);
  // Upright, the strings are spread across the width (no closer than a marker needs) and the frets are as long as a marker needs: the same length for the whole piece.
  // Beside its first string it keeps clear of the side of the window, for the rings of a note sounding there: on the right for a right hand, on the left for a left. Not where that would make it scroll.
  const clear = fixed ? Math.min(RING_ROOM, Math.max(0, room.width - uprightLeast(frame.neck.strings))) : 0;
  // The screen may give it its height (the player of CX-09 shares the window between the tab and the neck): lying, it is drawn that tall.
  const size = fixed
    ? { width: Math.max(room.width - clear, uprightLeast(frame.neck.strings)), height: length }
    : height !== undefined
      ? { width: drawn.width, height: Math.floor(height / scale) }
      : { width: drawn.width, height: neckHeight(frame.neck, room.width, room.height, stage) };
  // A window too narrow for the frets to stay readable scrolls sideways instead of shrinking the markers.
  const wide = size.width + clear > room.width;
  const side = frame.neck.handedness === "left" ? "paddingLeft" : "paddingRight";
  return (
    <div ref={ref} className="play-neck" data-lying={lying ? "" : undefined} style={asks}>
      <div
        className="play-neck-scroll"
        style={clear === 0 ? undefined : { [side]: px(clear) }}
        {...(wide ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}
      >
        <NeckView
          neck={frame.neck}
          markers={frame.markers}
          strings={frame.strings}
          size={size}
          scale={scale}
          title={frame.title}
          mode="play"
          fingers={frame.fingers}
          nowMs={frame.nowMs}
          cut={frame.cut}
          bends={frame.bends}
          vibrato={frame.vibrato}
        />
      </div>
    </div>
  );
}
