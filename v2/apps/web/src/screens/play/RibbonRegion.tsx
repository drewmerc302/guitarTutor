import type { ReactNode } from "react";
import { TabRibbon, type RibbonForm } from "../../parts";
import { useCommands, usePlay, usePlayFrame } from "../../session";
import { useMeasure } from "./measure";

/** The tab. Like the neck it reads the frame; the page it draws is only moved, not drawn again. */
export function RibbonRegion({ form }: { form: Extract<RibbonForm, "full" | "compact"> }): ReactNode {
  const [ref, room] = useMeasure<HTMLDivElement>({ width: 1180, height: 0 });
  const frame = usePlayFrame((f) => f);
  const loop = usePlay((s) => s.transport?.loop ?? null);
  const barCount = usePlay((s) => s.transport?.barCount);
  const { play } = useCommands();
  return (
    <div ref={ref} className="play-ribbon">
      {frame === null ? null : (
        <TabRibbon
          ribbon={frame.ribbon}
          span={frame.span}
          width={room.width}
          title="Tab"
          form={form}
          loop={loop}
          barCount={barCount}
          onSeek={play.seekToTick}
          // The ribbon counts bars from 0, the session from 1.
          onSeekBar={(index) => play.seekBar(index + 1)}
          onLoop={form === "full" ? play.setLoop : undefined}
        />
      )}
    </div>
  );
}
