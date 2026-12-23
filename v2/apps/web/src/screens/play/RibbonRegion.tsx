import type { ReactNode } from "react";
import { useScale } from "../../design";
import { PLAYHEAD_QUARTER, ribbonHeight, TabRibbon, ticksInViewFor, type RibbonForm, type RibbonTrim } from "../../parts";
import { useCommands, usePlay, usePlayFrame } from "../../session";
import { useMeasure } from "./measure";

/** The tab is drawn up to this many times larger where the window leaves it the room (a tall window gives it to the tab first). */
const MOST = 2.5;
/** Pixels of its own the tab keeps across at the least when it is drawn larger: a bar and a half of sixteenths. */
const LEAST_ACROSS = 576;

/**
 * The scale the tab is drawn at in a region `room` pixels: as large as the
 * height allows, between `least` and `MOST`, and never so large that less than
 * `LEAST_ACROSS` of its own pixels are left across.
 */
export function ribbonScale(room: { width: number; height: number }, lines: number, least: number, across = LEAST_ACROSS): number {
  const most = Math.max(least, Math.min(MOST, room.width / across));
  const scale = Math.max(least, Math.min(most, room.height / ribbonHeight(lines)));
  return Math.round(scale * 100) / 100;
}

interface RibbonRegionProps {
  form: Extract<RibbonForm, "full" | "compact">;
  least?: number;
  across?: number;
  /**
   * The tab is drawn at the UI scale S and nothing else (CX-09), its digits and lines never smaller or larger; where
   * there is less width it shows fewer bars. With `trim` it is as tall as its bars need (CX-05, a short window): the
   * paper over the staff and under it that nothing is written on is left off.
   */
  fixed?: boolean;
  /** Where the window is short: the tab is trimmed to what the bars on its page hold. */
  trimmed?: boolean;
  /** Told whenever the trim changes: the screen shares its height with it. */
  onTrim?: (trim: RibbonTrim) => void;
  /** The playhead stands a quarter of the way across (DX-09), so that more of the music ahead is on the page. */
  near?: boolean;
}

/**
 * The tab. Like the neck it reads the frame; the page it draws is only moved,
 * not drawn again. Without `height` it takes the height its region is given and
 * is drawn at the scale that fills it (Stage, a phone on its side); `least` is
 * the smallest scale, and the height the region keeps at the least; `across` the
 * pixels of its own it keeps across.
 */
export function RibbonRegion({ form, least = 1, across = LEAST_ACROSS, fixed = false, trimmed = false, onTrim, near = false }: RibbonRegionProps): ReactNode {
  const [ref, room] = useMeasure<HTMLDivElement>({ width: 1180, height: 0 });
  const k = useScale();
  const frame = usePlayFrame((f) => f);
  const loop = usePlay((s) => s.transport?.loop ?? null);
  const barCount = usePlay((s) => s.transport?.barCount);
  const { play } = useCommands();
  const lines = frame?.ribbon.lines ?? 6;
  const scale = fixed ? k : ribbonScale(room, lines, least, across);
  const width = Math.floor(room.width / scale);
  const piece = usePlay((s) => s.nowPlaying?.title ?? "");
  const ribbon =
    frame === null ? null : (
      <TabRibbon
        ribbon={frame.ribbon}
        span={frame.span}
        width={width}
        scale={scale}
        ticksInView={ticksInViewFor(width, form)}
        playheadAt={near ? PLAYHEAD_QUARTER : undefined}
        trimmed={fixed && trimmed}
        piece={piece}
        onTrim={onTrim}
        title="Tab"
        form={form}
        loop={loop}
        barCount={barCount}
        onSeek={play.seekToTick}
        // The ribbon counts bars from 0, the session from 1.
        onSeekBar={(index) => play.seekBar(index + 1)}
        onLoop={form === "full" ? play.setLoopBars : undefined}
      />
    );
  if (fixed) {
    // As tall as the tab is, trimmed or whole, at the UI scale: nothing is drawn smaller.
    return (
      <div ref={ref} className="play-ribbon" data-fixed="">
        {ribbon}
      </div>
    );
  }
  return (
    <div ref={ref} className="play-ribbon" style={{ minHeight: Math.ceil(ribbonHeight(lines) * least) }}>
      {ribbon}
    </div>
  );
}
