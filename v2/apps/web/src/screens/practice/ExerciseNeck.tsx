import { useLayoutEffect, useMemo, useState, type ReactNode, type RefObject } from "react";
import { useScale } from "../../design";
import { leastHeight, NeckView, neckHeight, neckSize, uprightLeast, uprightLength } from "../../neck";
import { TabRibbon } from "../../parts";
import { usePracticeFrame, type PlayFrame } from "../../session";
import { ticksAcross } from "./ticksAcross";
import { SHORT, useWidth } from "./useWidth";

/** The most a neck is drawn high until the room it has has been measured. */
const ROOM = 360;


/**
 * The pixels of the window that the neck may have: what is left of the window after everything else of the play area
 * (the title line, the tab, the control bar and what is between them). The page is measured, not guessed, so that it
 * follows the window, S and the text size. Beside the settings on a large window the bar is not pinned but under the
 * neck, and the window's height is the page's own, less the sides of the main area; the neck is then the room that
 * the other parts of that column leave. Until it has been measured it is `ROOM`.
 */
function useNeckRoom(host: RefObject<HTMLElement | null>, scale: number): { room: number; short: boolean } {
  const [room, setRoom] = useState(ROOM * scale);
  const [short, setShort] = useState(() => typeof window !== "undefined" && window.innerHeight < SHORT);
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
      let next: number;
      if (page.dataset.columns !== undefined) {
        // The column of the play area: the title line, the play area and the bar, one under the other, in the main area's height.
        const gap = Number.parseFloat(getComputedStyle(drill).rowGap) || 0;
        const main = page.closest<HTMLElement>("main");
        const style = main === null ? null : getComputedStyle(main);
        const space = main === null || style === null ? 0 : Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
        const from = main === null ? 0 : main.getBoundingClientRect().top + window.scrollY;
        const others = top.offsetHeight + play.offsetHeight - own + bar.offsetHeight + 2 * gap;
        next = window.innerHeight - from - space - others;
        // The row of the neck and the tab is as high as the settings beside it at the least: the neck may take that height without moving the bar.
        const side = page.querySelector<HTMLElement>(".practice-settings");
        if (side !== null) next = Math.max(next, side.offsetHeight - (play.offsetHeight - own));
      } else {
        // The bar is pinned to the bottom of the window: the neck has the window from its own top to the bar.
        const bottom = Number.parseFloat(getComputedStyle(bar).bottom);
        const above = el.getBoundingClientRect().top + window.scrollY;
        const under = el.offsetHeight - own;
        next = window.innerHeight - above - under - bar.offsetHeight - (Number.isFinite(bottom) ? bottom : 0);
      }
      setRoom(Math.max(0, Math.floor(next)));
      setShort(window.innerHeight < SHORT);
    };
    read();
    const watcher = new ResizeObserver(read);
    for (const target of [page, page.querySelector(".practice-top"), page.querySelector(".practice-settings"), page.querySelector('[data-part="transport"]')]) if (target !== null) watcher.observe(target);
    window.addEventListener("resize", read);
    return () => {
      watcher.disconnect();
      window.removeEventListener("resize", read);
    };
  }, [host, scale]);
  return { room, short };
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
  const { room, short } = useNeckRoom(host, scale);
  const frame = usePracticeFrame((f) => f);
  return (
    <div ref={host} className="practice-picture" data-part="exercise-picture">
      {frame === null ? null : <Drawn frame={frame} width={width} room={room} short={short} />}
    </div>
  );
}

function Drawn({ frame, width: measured, room, short }: { readonly frame: PlayFrame; readonly width: number; readonly room: number; readonly short: boolean }): ReactNode {
  // Worked out in the pixels of a window at the UI scale 1, and shown S times larger (CX-09); the tab below is worked out the same way.
  const scale = useScale();
  const width = Math.floor(measured / scale);
  const drawn = neckSize(frame.neck, width);
  // Upright (a narrow window held upright), as in Play: the strings spread across the width, no closer than a marker needs, and as long as 10 frets need for their markers, the same for the whole exercise.
  const upright = frame.neck.orientation !== "horizontal";
  // On a short window the strings go closer than the usual least (20 px apart, J78) where the room is under it; the tab is trimmed to what its bars need.
  const own = room / scale;
  const lying = short && own < leastHeight(frame.neck.strings) ? Math.min(neckHeight(frame.neck, width, Number.MAX_SAFE_INTEGER, false), Math.max(leastHeight(frame.neck.strings, true), Math.floor(own))) : neckHeight(frame.neck, width, own, false);
  const size = upright ? { width: Math.max(width, uprightLeast(frame.neck.strings)), height: uprightLength() } : { width: drawn.width, height: lying };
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
      <div className="practice-preview">
        <TabRibbon form="full" ribbon={ribbon} span={span} width={width} scale={scale} ticksInView={across} trimmed={short} piece={frame.title} title="The exercise as tab" />
      </div>
    </>
  );
}
