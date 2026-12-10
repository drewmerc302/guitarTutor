import type { Key, MarkerSettings } from "@gt/contracts";
import { markerVMs, stringVMs } from "@gt/viewmodels";
import { useState } from "react";
import { deviceOutputLatency } from "../audio";
import { Neck, TabRibbon } from "../reference";
import { useRuntimeSnapshot, type Runtime } from "../transport";
import { getAudio } from "./audioEngine";
import type { PreparedPiece } from "./protocol";
import { createStableVMs } from "./stableVMs";

const NECK_SIZE = { width: 900, height: 220 } as const;
const RIBBON_SIZE = { width: 900, height: 200 } as const;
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
