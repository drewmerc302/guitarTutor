import type { Key, MarkerSettings } from "@gt/contracts";
import { bendGaugeVM, markerVMs, stringVMs } from "@gt/viewmodels";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { deviceOutputLatency } from "../audio";
import { Heading, spaceUnit } from "../design";
import { NeckView as OverprintNeck, neckSize } from "../neck";
import { Neck, TabRibbon } from "../reference";
import { useRuntimeSnapshot, type Runtime } from "../transport";
import { getAudio } from "../session/host/audioEngine";
import type { PreparedPiece } from "../session/host/protocol";
import { createStableVMs } from "../session/host/stableVMs";

const NECK_SIZE = { width: 900, height: 220 } as const;
const RIBBON_SIZE = { width: 900, height: 200 } as const;
/** Widest the overprint neck is drawn, unless its frets need more. */
const OVERPRINT_MAX_WIDTH = 1180;
/** The ribbon shows the current bar and the three after it. */
const RIBBON_BARS = 4;

/** The runtime and the piece it was built for: always passed together, so a frame is never drawn on another piece's instrument. */
interface ViewProps {
  runtime: Runtime;
  piece: PreparedPiece;
}

/** The neck from the runtime snapshot; re-renders every frame, nothing else does. */
export function NeckView({ runtime, piece, settings }: ViewProps & { settings: MarkerSettings }) {
  const snapshot = useRuntimeSnapshot(runtime);
  const [stable] = useState(createStableVMs);
  const instrument = piece.timeline.instrument;
  const neck = stable.neck(instrument, snapshot.camera.loFret, snapshot.camera.hiFret, "horizontal", "right");
  const markers = markerVMs(snapshot.frame, neck, settings, { key: piece.key as Key, instrument });
  const strings = stringVMs(snapshot.frame, neck, settings);
  return <Neck neck={neck} markers={markers} strings={strings} size={NECK_SIZE} title="Fretboard" nowMs={performance.now()} />;
}

/** The Overprint neck in Play mode, on a newsprint panel as wide as the page allows, under the lens title. */
export function OverprintView({ runtime, piece, settings }: ViewProps & { settings: MarkerSettings }) {
  const snapshot = useRuntimeSnapshot(runtime);
  const [stable] = useState(createStableVMs);
  const room = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  useLayoutEffect(() => {
    const el = room.current;
    if (el === null) return undefined;
    const measure = (): void => setAvailable(Math.floor(el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { frame, camera } = snapshot;
  const instrument = piece.timeline.instrument;
  const neck = stable.neck(instrument, camera.loFret, camera.hiFret, "horizontal", "right");
  const size = useMemo(() => neckSize(neck, available), [neck, available]);
  const scrolls = available > 0 && size.width > available;
  const markers = markerVMs(frame, neck, settings, { key: piece.key as Key, instrument });
  const strings = stringVMs(frame, neck, settings);
  return (
    <div className="op" style={{ maxWidth: OVERPRINT_MAX_WIDTH, padding: `${spaceUnit * 5}px 0 ${spaceUnit * 3}px` }}>
      <div style={{ padding: `0 ${spaceUnit * 6}px` }}>
        <Heading level={4} size={56}>
          {frame.title}
        </Heading>
      </div>
      {/*
        The neck bleeds off both sides of the panel, and scrolls when the whole of it is in view. Only then is this a
        region and a tab stop: the arrow keys scroll it (the harness leaves them alone in a `data-scroller`).
      */}
      <div ref={room} style={{ overflowX: "auto" }} {...(scrolls ? { role: "region", "aria-label": "Fretboard, scrollable", tabIndex: 0, "data-scroller": "" } : {})}>
        {available === 0 ? null : (
          <OverprintNeck
            neck={neck}
            markers={markers}
            strings={strings}
            size={size}
            title={frame.title}
            mode="play"
            nowMs={snapshot.playing ? performance.now() : undefined}
            bends={frame.active.map(bendGaugeVM).filter((b) => b !== null)}
            vibrato={frame.active.filter((a) => a.vibrato !== undefined).map((a) => a.eventId)}
          />
        )}
      </div>
    </div>
  );
}

/** The tab ribbon: the VM is rebuilt when the bar window or the loop changes, not per frame. */
export function RibbonView({ runtime, piece }: ViewProps) {
  const snapshot = useRuntimeSnapshot(runtime);
  const [stable] = useState(createStableVMs);
  const { bars } = piece.timeline;
  const last = bars.length - 1;
  const current = Math.min(last, Math.max(0, snapshot.position.bar));
  const startTick = bars[current]?.startTick ?? 0;
  const endTick = bars[Math.min(last, current + RIBBON_BARS - 1)]?.endTick ?? piece.timeline.endTick;
  const ribbon = stable.ribbon(piece.timeline, startTick, endTick, snapshot.transport.loop, Math.max(0, snapshot.position.tick));
  return <TabRibbon ribbon={ribbon} size={RIBBON_SIZE} title="Tab ribbon" />;
}

/**
 * Fps, audio-to-visual offset, bar, beat, tick, transport state, clock mode and the device latency estimate.
 * Everything is read straight off the snapshot (no view-model call per frame: `transportVM` maps every tempo point
 * and freezes its result, which a 200,000-point tempo map makes expensive); the bar count is the unrolled bar list's length.
 */
export function Readouts({ runtime }: { runtime: Runtime }) {
  const snapshot = useRuntimeSnapshot(runtime);
  const { position, transport } = snapshot;
  const barCount = transport.timing.barStarts.length;
  const bar = position.inCountIn ? 1 : Math.min(Math.max(1, position.bar + 1), Math.max(1, barCount));
  const state = snapshot.calibrating ? "calibrating" : snapshot.playing ? "playing" : "paused";
  const latencyMs = deviceOutputLatency(getAudio().ctx) * 1000;
  const rows: [string, string, string][] = [
    ["fps", "Frames per second", snapshot.fps.toFixed(1)],
    ["offset", "Audio to visual offset (ms)", snapshot.offsetMs.toFixed(1)],
    ["bar", "Bar", String(bar)],
    ["bar-count", "Bars in the piece", String(barCount)],
    ["beat", "Beat", position.beat.toFixed(2)],
    ["tick", "Tick", String(Math.round(position.tick))],
    ["group", "Group", String(transport.group)],
    ["state", "Transport", state],
    ["clock", "Clock mode", transport.mode],
    ["latency", "Device output latency estimate (ms)", latencyMs.toFixed(1)],
  ];
  return (
    <dl aria-label="Readouts">
      {rows.map(([name, label, value]) => (
        <div key={name} style={{ display: "flex", gap: 8 }}>
          <dt>{label}</dt>
          <dd data-readout={name} style={{ margin: 0 }}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
