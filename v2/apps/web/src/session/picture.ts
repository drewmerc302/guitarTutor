/**
 * The picture of a piece at one moment: what the neck and the tab draw. The
 * player and Practice both make it here, so an exercise looks on the neck in
 * Practice exactly as it does in the player, and there is one way to turn a
 * published frame into markers.
 */

import type { ColorBy, FretboardFrame, Key, LoopRange, MarkerVM, Timeline, TransportPosition, Viewport, FretWindow } from "@gt/contracts";
import { bendGaugeVM, markerVMs, stringVMs } from "@gt/viewmodels";
import { fromNut, widen } from "../neck/window";
import { createMemo } from "./store";
import type { StableVMs } from "./host/stableVMs";
import type { PreparedPiece } from "./host/protocol";
import type { Fingering, PlayFrame } from "./types";

/** The tab shows the bar before the current one, the current one and the two after it. */
export const RIBBON_BEFORE = 1;
export const RIBBON_AFTER = 2;
/** A suggested finger counts as known from this confidence on. */
const FINGER_MIN_CONFIDENCE = 0.5;

/** What one published frame of a runtime says, or the same for a piece at rest. */
export interface Shown {
  frame: FretboardFrame;
  camera: Viewport;
  position: TransportPosition;
  loop: LoopRange | undefined;
  playing: boolean;
  countingIn: boolean;
}

/** What is drawn of a frame beyond the frame itself. */
export interface PictureWorld {
  timeline: Timeline;
  key: Key;
  stable: StableVMs;
  /** Keeps what is the same from one frame to the next the same object (the span of the tab). */
  memo: ReturnType<typeof createMemo>;
  look: Parameters<typeof markerVMs>[2];
  orientation: "horizontal" | "vertical";
  handedness: "right" | "left";
  /** Goes up whenever the picture jumps instead of moving on. */
  cut: number;
  /** Wall-clock milliseconds while playing, `undefined` while still. */
  nowMs: number | undefined;
  /** How many frets the neck is asked to show (CX-09): the camera's window is widened to it, never narrowed. Left out, the camera's own. */
  frets?: number | undefined;
  /** The frets the neck shows whatever the camera does: it stays still. */
  still?: FretWindow | undefined;
  /** The tab holds the whole piece and not the bars round the current one: a drill is short, and is read ahead of where it is. */
  whole?: boolean | undefined;
  /** The frame has the key of now and, as its dimmed markers, the next one: each is printed in an ink of its own. */
  keys?: boolean | undefined;
}

/** The picture of one frame; each part is worked out when it is first read. */
export function pictureOf(s: Shown, w: PictureWorld): PlayFrame {
  const { timeline } = w;
  const { bars } = timeline;
  const last = bars.length - 1;
  const current = Math.min(last, Math.max(0, s.position.bar));
  const tick = Math.max(0, s.position.tick);
  const startTick = bars[w.whole === true ? 0 : Math.max(0, current - RIBBON_BEFORE)]?.startTick ?? 0;
  const endTick = bars[w.whole === true ? last : Math.min(last, current + RIBBON_AFTER)]?.endTick ?? timeline.endTick;
  const parts = createMemo();
  const frame: PlayFrame = {
    get neck() {
      // Widened round the camera's window: every fretted note it keeps in view stays in view, and it moves exactly when the camera does.
      const { loFret, hiFret } = w.still ?? fromNut(w.frets === undefined ? s.camera : widen(s.camera, w.frets, timeline.instrument.frets));
      return w.stable.neck(timeline.instrument, loFret, hiFret, w.orientation, w.handedness);
    },
    get markers() {
      return parts("markers", [], () => {
        const drawn = markerVMs(s.frame, frame.neck, w.look, { key: w.key, instrument: timeline.instrument });
        return w.keys === true ? inTwoInks(drawn) : drawn;
      });
    },
    get strings() {
      return parts("strings", [], () => stringVMs(s.frame, frame.neck, w.look));
    },
    get bends() {
      return parts("bends", [], () => s.frame.active.map(bendGaugeVM).filter((b) => b !== null));
    },
    get vibrato() {
      return parts("vibrato", [], () => s.frame.active.filter((a) => a.vibrato !== undefined).map((a) => a.eventId));
    },
    fingers: w.look.labels === "finger",
    title: s.frame.title,
    get ribbon() {
      return parts("ribbon", [], () => w.stable.ribbon(timeline, startTick, endTick, s.loop, tick));
    },
    bar: current,
    tick,
    span: w.memo("span", [startTick, endTick], () => ({ startTick, endTick })),
    cut: w.cut,
    place: s.countingIn ? "count-in" : `bar ${String(current + 1)}, beat ${String(Math.max(1, Math.floor(s.position.beat)))}`,
    nowMs: w.nowMs,
  };
  return frame;
}

/** The ink of what is played now, and of what comes next: two of the inks that tell the shapes of a chord apart. */
export const NOW_INK = "inversion:0";
export const NEXT_INK = "inversion:1";

function inTwoInks(markers: readonly MarkerVM[]): MarkerVM[] {
  return markers.map((m): MarkerVM => {
    if (m.kind === "context" && m.tier === "dimmed") return { ...m, tier: "current", colorKey: NEXT_INK, a11yLabel: `${m.a11yLabel}, next key` };
    return m.kind === "context" || m.kind === "active" || m.kind === "upcoming" ? { ...m, colorKey: NOW_INK } : m;
  });
}

/** How much of a piece has fingers to show as fact: color by finger needs them. */
export function fingersOf(piece: PreparedPiece): { fingering: Fingering; fingersKnown: boolean } {
  let known = 0;
  let written = 0;
  let suggested = 0;
  for (const e of piece.timeline.events) {
    if (e.finger === undefined) continue;
    if (e.fingerSource === "inferred") suggested++;
    else written++;
    if (e.fingerSource !== "inferred" || (e.fingerConfidence ?? 0) >= FINGER_MIN_CONFIDENCE) known++;
  }
  return {
    fingering: suggested > 0 ? "suggested" : written > 0 ? "written" : "none",
    fingersKnown: known * 2 >= piece.timeline.events.length,
  };
}

/** Color by finger falls back to role when the fingers are too uncertain to show as fact. */
export const colorByIn = (colorBy: ColorBy, fingersKnown: boolean): ColorBy => (colorBy === "finger" && !fingersKnown ? "role" : colorBy);
