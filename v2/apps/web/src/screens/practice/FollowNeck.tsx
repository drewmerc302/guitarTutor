import type { MarkerVM, NeckVM } from "@gt/contracts";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useScale } from "../../design";
import { leastHeight, mostHeight, NeckView, type NeckFollow } from "../../neck";
import { areaOf, USUAL_HEIGHT } from "./ProgressionNeck";

export interface FollowNeckProps {
  readonly neck: NeckVM | null;
  readonly markers: readonly MarkerVM[];
  readonly follow: NeckFollow | undefined;
  /** The frets that are shaded. */
  readonly from: number;
  readonly to: number;
  readonly title: string;
  /** The markers have the number of the finger in them. */
  readonly fingers?: boolean;
}

/**
 * The neck of a page that plays: as large as the room that is left for it. It is drawn once for what it shows; what goes
 * with every frame on it is moved by the page. For sight only: the same is under it in words.
 */
export function FollowNeck({ neck, markers, follow, from, to, title, fingers = false }: FollowNeckProps): ReactNode {
  const scaleOf = useScale();
  const host = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ width: 640, height: 0 });
  useLayoutEffect(() => {
    const el = host.current;
    if (el === null) return;
    const read = (): void => {
      const { width, height } = el.getBoundingClientRect();
      const next = { width: Math.floor(width), height: Math.floor(height) };
      setRoom((was) => (was.width === next.width && was.height === next.height ? was : next));
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  const outline = useMemo(() => (neck === null ? [] : areaOf(neck, { from, to })), [neck, from, to]);
  const least = neck === null ? 0 : leastHeight(neck.strings);
  const height = neck === null ? 0 : Math.max(least, Math.min(mostHeight(neck.strings) * scaleOf, room.height));
  const scale = Math.max(1, Math.min(scaleOf, height / USUAL_HEIGHT));
  return (
    <div ref={host} className="jam-neck" data-part="jam-neck" aria-hidden="true" style={{ minHeight: least }}>
      {neck === null || room.height === 0 ? null : (
        <NeckView
          neck={neck}
          markers={markers}
          strings={neck.stringLines}
          size={{ width: Math.floor(room.width / scale), height: height / scale }}
          scale={scale}
          title={title}
          mode="explore"
          openGround={false}
          outline={outline}
          outlineForm="band"
          follow={follow}
          fingers={fingers}
        />
      )}
    </div>
  );
}
