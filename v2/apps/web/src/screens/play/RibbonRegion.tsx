import type { ReactNode } from "react";
import { ribbonHeight, TabRibbon, ticksInViewFor, type RibbonForm } from "../../parts";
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

/**
 * The tab. Like the neck it reads the frame; the page it draws is only moved,
 * not drawn again. It takes the height its region is given and is drawn at the
 * scale that fills it; `least` is the smallest scale, and the height the region
 * keeps at the least; `across` the pixels of its own it keeps across.
 */
export function RibbonRegion({ form, least = 1, across = LEAST_ACROSS }: { form: Extract<RibbonForm, "full" | "compact">; least?: number; across?: number }): ReactNode {
  const [ref, room] = useMeasure<HTMLDivElement>({ width: 1180, height: 0 });
  const frame = usePlayFrame((f) => f);
  const loop = usePlay((s) => s.transport?.loop ?? null);
  const barCount = usePlay((s) => s.transport?.barCount);
  const { play } = useCommands();
  const lines = frame?.ribbon.lines ?? 6;
  const scale = ribbonScale(room, lines, least, across);
  const width = Math.floor(room.width / scale);
  return (
    <div ref={ref} className="play-ribbon" style={{ minHeight: Math.ceil(ribbonHeight(lines) * least) }}>
      {frame === null ? null : (
        <TabRibbon
          ribbon={frame.ribbon}
          span={frame.span}
          width={width}
          scale={scale}
          ticksInView={ticksInViewFor(width, form)}
          title="Tab"
          form={form}
          loop={loop}
          barCount={barCount}
          onSeek={play.seekToTick}
          // The ribbon counts bars from 0, the session from 1.
          onSeekBar={(index) => play.seekBar(index + 1)}
          onLoop={form === "full" ? play.setLoopBars : undefined}
        />
      )}
    </div>
  );
}
