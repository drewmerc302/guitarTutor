import { useLayoutEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { useScale } from "../../design";
import { leastHeight, NeckView, neckHeight, neckSize, uprightLeast, uprightLength } from "../../neck";
import { ribbonHeight, TabRibbon } from "../../parts";
import { usePracticeFrame, type PlayFrame } from "../../session";
import { ticksAcross } from "./ticksAcross";
import { useWidth } from "./useWidth";

/** The most a neck is drawn high until the room it has has been measured. */
const ROOM = 360;

/**
 * The most of the tab's top that is not shown, in its own pixels, where the window is too low for the neck at its
 * least and the tab whole (1000 x 510): the row of bar numbers and the marks over the notes. The lines and the
 * digits are never cut and never drawn smaller (04 section 3.1).
 */
const CROP_MAX = 50;

/**
 * The pixels of the window that the neck may have: what is left of the window after everything else of the play area
 * (the title line, the tab, the control bar and what is between them). The page is measured, not guessed, so that it
 * follows the window, S and the text size. Beside the settings on a large window the bar is not pinned but under the
 * neck, and the window's height is the page's own, less the sides of the main area; the neck is then the room that
 * the other parts of that column leave. Until it has been measured it is `ROOM`.
 */
function useNeckRoom(host: RefObject<HTMLElement | null>, scale: number): number {
  const [room, setRoom] = useState(ROOM * scale);
  useLayoutEffect(() => {
    const el = host.current;
    const page = el?.closest<HTMLElement>(".practice") ?? null;
    if (el === null || page === null) return;
    const read = (): void => {
      const bar = page.querySelector<HTMLElement>('[data-part="transport"]');
      const neck = el.querySelector<HTMLElement>(".practice-neck");
      const top = page.querySelector<HTMLElement>(".practice-top");
      const play = page.querySelector<HTMLElement>(".practice-play");
      const drill = page.querySelector<HTMLElement>(".practice-stack");
      if (bar === null || neck === null || top === null || play === null || drill === null) return;
      const own = neck.offsetHeight;
      // The room is worked out for the whole tab; what the tab gives up of its top is the neck's (see Drawn).
      const preview = el.querySelector<HTMLElement>(".practice-preview");
      const cropped = preview === null ? 0 : Number(preview.dataset.crop ?? 0) * scale;
      let next: number;
      if (page.dataset.columns !== undefined) {
        // The column of the play area: the title line, the play area and the bar, one under the other, in the main area's height.
        const gap = Number.parseFloat(getComputedStyle(drill).rowGap) || 0;
        const main = page.closest<HTMLElement>("main");
        const style = main === null ? null : getComputedStyle(main);
        const space = main === null || style === null ? 0 : Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
        const from = main === null ? 0 : main.getBoundingClientRect().top + window.scrollY;
        const others = top.offsetHeight + play.offsetHeight + cropped - own + bar.offsetHeight + 2 * gap;
        next = window.innerHeight - from - space - others;
      } else {
        // The bar is pinned to the bottom of the window: the neck has the window from its own top to the bar.
        const bottom = Number.parseFloat(getComputedStyle(bar).bottom);
        const above = el.getBoundingClientRect().top + window.scrollY;
        const under = el.offsetHeight + cropped - own;
        next = window.innerHeight - above - under - bar.offsetHeight - (Number.isFinite(bottom) ? bottom : 0);
      }
      setRoom(Math.max(0, Math.floor(next)));
    };
    read();
    const watcher = new ResizeObserver(read);
    for (const target of [page, page.querySelector(".practice-top"), page.querySelector('[data-part="transport"]')]) if (target !== null) watcher.observe(target);
    window.addEventListener("resize", read);
    return () => {
      watcher.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [host, scale]);
  return room;
}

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
  const scale = useScale();
  const room = useNeckRoom(host, scale);
  const frame = usePracticeFrame((f) => f);
  return (
    <div ref={host} className="practice-picture" data-part="exercise-picture">
      {frame === null ? null : <Drawn frame={frame} width={width} room={room} />}
    </div>
  );
}

function Drawn({ frame, width: measured, room }: { readonly frame: PlayFrame; readonly width: number; readonly room: number }): ReactNode {
  // Worked out in the pixels of a window at the UI scale 1, and shown S times larger (CX-09); the tab below is worked out the same way.
  const scale = useScale();
  const width = Math.floor(measured / scale);
  const drawn = neckSize(frame.neck, width);
  // Upright (a narrow window held upright), as in Play: the strings spread across the width, no closer than a marker needs, and as long as 10 frets need for their markers, the same for the whole exercise.
  const upright = frame.neck.orientation !== "horizontal";
  // Where the window cannot hold the tab whole and the neck at its least, the tab gives up the top of it, which the neck gets.
  const deficit = Math.max(0, leastHeight(frame.neck.strings) - room / scale);
  const crop = upright ? 0 : Math.min(CROP_MAX, Math.ceil(deficit));
  const size = upright
    ? { width: Math.max(width, uprightLeast(frame.neck.strings)), height: uprightLength() }
    : { width: drawn.width, height: neckHeight(frame.neck, width, room / scale + crop, false) };
  // A window too narrow for the frets to stay readable scrolls sideways instead of shrinking the markers.
  const wide = size.width > width;
  // The tab is drawn again for every frame, its window of bars only when the bars change.
  const { ribbon, span } = frame;
  const across = useMemo(() => ticksAcross(ribbon, span, width), [ribbon.bars, span, width]);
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
      <div className="practice-preview" data-crop={crop} style={crop === 0 ? undefined : { height: Math.round((ribbonHeight(ribbon.lines) - crop) * scale), overflow: "hidden" }}>
        <div style={crop === 0 ? undefined : { marginTop: -Math.round(crop * scale) }}>
          <TabRibbon form="full" ribbon={ribbon} span={span} width={width} scale={scale} ticksInView={across} title="The exercise as tab" />
        </div>
      </div>
    </>
  );
}
