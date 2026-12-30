import { useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useScale } from "../../design";
import { leastHeight, NeckView, neckHeight, neckSize, uprightLeast, uprightLength, useReducedMotion } from "../../neck";
import { LEAD, PAGED_AT, TabRibbon } from "../../parts";
import { usePractice, usePracticeFrame, type PlayFrame } from "../../session";
import { CountIn } from "./CountIn";
import { ScaleProblem } from "./Problem";
import { AFTER_PX, FIRST_NOTE_PX, ticksAcross } from "./ticksAcross";
import { SHORT, useWidth } from "./useWidth";

/** The room kept beside a note that is brought into sight on a neck that is wider than its place, in pixels. */
const NOTE_ROOM = 48;

/** Moves a neck that is wider than its place so that the note that sounds is in sight, and the next one too where both fit. It moves only when one of them is not. */
function useNoteInSight(strip: RefObject<HTMLDivElement | null>, wide: boolean, markers: PlayFrame["markers"], playing: boolean): void {
  const still = useReducedMotion();
  const at = markers.flatMap((m) => (m.kind === "active" || m.kind === "upcoming" ? [`${m.kind} ${String(m.string)}/${String(m.fret)}`] : [])).join(" ");
  useLayoutEffect(() => {
    const el = strip.current;
    if (el === null || !wide || !playing) return;
    const from = el.getBoundingClientRect().left - el.scrollLeft;
    const middles = (kind: string): number[] =>
      [...el.querySelectorAll(`[data-kind="${kind}"]`)].map((m) => {
        const { left, width } = m.getBoundingClientRect();
        return left + width / 2 - from;
      });
    const now = middles("active");
    if (now.length === 0) return;
    const both = [...now, ...middles("upcoming")];
    const fit = (list: number[]): boolean => Math.max(...list) - Math.min(...list) + 2 * NOTE_ROOM <= el.clientWidth;
    const want = fit(both) ? both : now;
    const lo = Math.min(...want) - NOTE_ROOM;
    const hi = Math.max(...want) + NOTE_ROOM;
    if (lo >= el.scrollLeft && hi <= el.scrollLeft + el.clientWidth) return;
    el.scrollTo({ left: (lo + hi - el.clientWidth) / 2, behavior: still ? "auto" : "smooth" });
  }, [strip, wide, playing, still, at]);
}

/** The most a neck is drawn high until the room it has has been measured. */
const ROOM = 360;

/** How much too long a neck with few notes on it may be and still be drawn in the width there is. */
const NARROWER = 1.2;

/**
 * The pixels of the window that the neck may have: what is left of the window after everything else of the play area
 * (the title line, the tab and what is between them). The page is measured, not guessed, so that it
 * follows the window, S and the text size. Until it has been measured it is `ROOM`.
 */
function useNeckRoom(host: RefObject<HTMLElement | null>, scale: number): { room: number; short: boolean } {
  const [room, setRoom] = useState(ROOM * scale);
  const [short, setShort] = useState(() => typeof window !== "undefined" && window.innerHeight < SHORT);
  useLayoutEffect(() => {
    const el = host.current;
    const page = el?.closest<HTMLElement>(".practice") ?? null;
    if (el === null || page === null) return;
    const read = (): void => {
      const neck = el.querySelector<HTMLElement>(".practice-neck");
      if (neck === null) return;
      // What fills the room that is left (the boxes of the keys) counts as the least it needs, or the neck and it would each wait for the other.
      const tall = (c: HTMLElement): number => (c.dataset.fills === undefined ? c.offsetHeight : parseFloat(getComputedStyle(c).minHeight) || 0);
      const under = ([...el.children] as HTMLElement[]).filter((c) => c !== neck).reduce((sum, c) => sum + tall(c) + (parseFloat(getComputedStyle(el).rowGap) || 0), 0);
      const above = el.getBoundingClientRect().top + window.scrollY;
      setRoom(Math.max(0, Math.floor(window.innerHeight - above - under - (parseFloat(getComputedStyle(page).paddingBottom) || 0))));
      setShort(window.innerHeight < SHORT);
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(page);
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
export function ExerciseNeck({ under, whole = false }: { /** What stands under the neck in place of the tab. */ readonly under?: ReactNode; /** All of the neck is in use, with few notes on it: its frets may be somewhat narrower than usual, so that all of them are in sight. */ readonly whole?: boolean }): ReactNode {
  const [host, width] = useWidth<HTMLDivElement>();
  const scale = useScale();
  const { room, short } = useNeckRoom(host, scale);
  const frame = usePracticeFrame((f) => f);
  return (
    <div ref={host} className="practice-picture" data-part="exercise-picture">
      {frame === null ? null : <Drawn frame={frame} width={width} room={room} short={short} under={under} whole={whole} />}
    </div>
  );
}

/**
 * The tab of the drill made from the view on the neck, or why there is none. `across` is the width of the column in
 * pixels of the window. It reads the frame, so it is drawn again for every one and nothing round it is.
 */
export function DrillTab({ across, trimmed }: { readonly across: number; readonly trimmed: boolean }): ReactNode {
  const scale = useScale();
  const none = usePractice((s) => s.drill.problem !== null);
  const frame = usePracticeFrame((f) => (none ? null : f));
  return (
    <div className="practice-tab" data-part="exercise-picture">
      {frame === null ? <ScaleProblem /> : <Tab frame={frame} width={Math.floor(across / scale)} trimmed={trimmed} />}
    </div>
  );
}

/**
 * The whole drill as tab, from its first note at the left. At rest it is as long as it is and scrolls sideways by hand,
 * with a bar that shows how much more there is; while it plays it is as wide as the column and moves by itself.
 */
function Tab({ frame, width, trimmed }: { readonly frame: PlayFrame; readonly width: number; readonly trimmed: boolean }): ReactNode {
  const scale = useScale();
  const paged = useReducedMotion();
  // The tab is drawn again for every frame, its bars only when the drill changes.
  const { ribbon, span } = frame;
  const across = useMemo(() => ticksAcross(ribbon, span, width), [ribbon.bars, span, width]);
  const strip = useRef<HTMLDivElement>(null);
  // Another drill is read from its start.
  useLayoutEffect(() => {
    if (strip.current !== null) strip.current.scrollLeft = 0;
  }, [ribbon.bars]);
  const first = paged ? PAGED_AT : FIRST_NOTE_PX;
  const long = across === undefined ? width : Math.ceil(first - LEAD + ((span.endTick - span.startTick) / across) * width + AFTER_PX);
  const own = frame.nowMs === undefined ? Math.max(width, long) : width;
  return (
    <div ref={strip} className="practice-preview practice-tab-strip" {...(own > width ? { role: "region", tabIndex: 0, "aria-label": "Tab, scrolls sideways" } : {})}>
      <TabRibbon form="full" ribbon={ribbon} span={span} width={own} scale={scale} ticksInView={across === undefined ? undefined : (across * own) / width} playheadAt={first / own} trimmed={trimmed} piece={frame.title} again={frame.nowMs !== undefined} title="The exercise as tab" />
      <CountIn at={first} />
    </div>
  );
}

function Drawn({ frame, width: measured, room, short, under, whole }: { readonly frame: PlayFrame; readonly width: number; readonly room: number; readonly short: boolean; readonly under: ReactNode; readonly whole: boolean }): ReactNode {
  // Worked out in the pixels of a window at the UI scale 1, and shown S times larger (CX-09); the tab below is worked out the same way.
  const scale = useScale();
  const width = Math.floor(measured / scale);
  const drawn = neckSize(frame.neck, width);
  // Upright (a narrow window held upright), as in Play: the strings spread across the width, no closer than a marker needs, and as long as 10 frets need for their markers, the same for the whole exercise.
  const upright = frame.neck.orientation !== "horizontal";
  // On a short window the strings go closer than the usual least (20 px apart, J78) where the room is under it; the tab is trimmed to what its bars need.
  const own = room / scale;
  const lying = short && own < leastHeight(frame.neck.strings) ? Math.min(neckHeight(frame.neck, width, Number.MAX_SAFE_INTEGER, false), Math.max(leastHeight(frame.neck.strings, true), Math.floor(own))) : neckHeight(frame.neck, width, own, false);
  const size = upright ? { width: Math.max(width, uprightLeast(frame.neck.strings)), height: uprightLength() } : { width: whole && drawn.width <= width * NARROWER ? width : drawn.width, height: lying };
  // A window too narrow for the frets to stay readable scrolls sideways instead of shrinking the markers.
  const wide = size.width > width;
  const strip = useRef<HTMLDivElement>(null);
  useNoteInSight(strip, wide, frame.markers, frame.nowMs !== undefined);
  return (
    <>
      <div className="practice-neck" style={{ height: Math.round(size.height * scale) }}>
        <div ref={strip} className="practice-neck-scroll" {...(wide ? { role: "region", tabIndex: 0, "aria-label": "Neck, scrolls sideways" } : {})}>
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
      {under ?? <Tab frame={frame} width={width} trimmed={short} />}
    </>
  );
}
