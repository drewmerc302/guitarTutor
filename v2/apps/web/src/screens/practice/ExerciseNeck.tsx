import type { ReactNode } from "react";
import { useScale } from "../../design";
import { NeckView, neckHeight, neckSize, uprightLeast, uprightLength } from "../../neck";
import { TabRibbon } from "../../parts";
import { usePracticeFrame, type PlayFrame } from "../../session";
import { useWidth } from "./useWidth";

/** The most a neck is drawn high: what the shape of a fretboard allows is lower in all but a very wide window. */
const ROOM = 360;

/**
 * The exercise, on the same neck the player draws and over its tab: at rest the
 * first notes where they will be played, while it plays the notes lighting as
 * they sound, the camera following and the playhead moving. It reads the frame,
 * so it and the tab are what is drawn again for every frame, and nothing else on
 * the screen is. The neck is as high as its shape allows from the first frame to
 * the last (one height for the whole exercise), so nothing moves while it plays.
 */
export function ExerciseNeck(): ReactNode {
  const [host, width] = useWidth<HTMLDivElement>();
  const frame = usePracticeFrame((f) => f);
  return (
    <div ref={host} className="practice-picture" data-part="exercise-picture">
      {frame === null ? null : <Drawn frame={frame} width={width} />}
    </div>
  );
}

function Drawn({ frame, width: measured }: { readonly frame: PlayFrame; readonly width: number }): ReactNode {
  // Worked out in the pixels of a window at the UI scale 1, and shown S times larger (CX-09); the tab below is given the real width.
  const scale = useScale();
  const width = Math.floor(measured / scale);
  const drawn = neckSize(frame.neck, width);
  // Upright (a narrow window held upright), as in Play: the strings spread across the width, no closer than a marker needs, and as long as 10 frets need for their markers, the same for the whole exercise.
  const upright = frame.neck.orientation !== "horizontal";
  const size = upright
    ? { width: Math.max(width, uprightLeast(frame.neck.strings)), height: uprightLength() }
    : { width: drawn.width, height: neckHeight(frame.neck, width, ROOM, false) };
  // A window too narrow for the frets to stay readable scrolls sideways instead of shrinking the markers.
  const wide = size.width > width;
  return (
    <>
      <div className="practice-neck" style={{ height: Math.round(size.height * scale) }}>
        <div className="practice-neck-scroll" {...(wide ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}>
          <NeckView
            neck={frame.neck}
            markers={frame.markers}
            strings={frame.strings}
            size={size}
            scale={scale}
            title={frame.title}
            mode="play"
            nowMs={frame.nowMs}
            cut={frame.cut}
            bends={frame.bends}
            vibrato={frame.vibrato}
          />
        </div>
      </div>
      <div className="practice-preview">
        <TabRibbon form="full" ribbon={frame.ribbon} span={frame.span} width={measured} title="The exercise as tab" />
      </div>
    </>
  );
}
