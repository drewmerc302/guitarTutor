import type { Key, MarkerSettings } from "@gt/contracts";
import { markerVMs, stringVMs, transportVM } from "@gt/viewmodels";
import { useRef } from "react";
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

interface ViewProps {
  runtime: Runtime;
  piece: PreparedPiece;
}

/** The neck from the runtime snapshot; re-renders every frame, nothing else does. */
export function NeckView({ runtime, piece, settings }: ViewProps & { settings: MarkerSettings }) {
  const snapshot = useRuntimeSnapshot(runtime);
  const stable = useRef(createStableVMs()).current;
  const instrument = piece.timeline.instrument;
  const neck = stable.neck(instrument, snapshot.camera.loFret, snapshot.camera.hiFret, "horizontal", "right");
  const markers = markerVMs(snapshot.frame, neck, settings, { key: piece.key as Key, instrument });
  const strings = stringVMs(snapshot.frame, neck, settings);
  return <Neck neck={neck} markers={markers} strings={strings} size={NECK_SIZE} title="Fretboard" nowMs={performance.now()} />;
}

/** The tab ribbon: the VM is rebuilt when the bar window or the loop changes, not per frame. */
export function RibbonView({ runtime, piece }: ViewProps) {
  const snapshot = useRuntimeSnapshot(runtime);
  const stable = useRef(createStableVMs()).current;
  const { bars } = piece.timeline;
  const last = bars.length - 1;
  const current = Math.min(last, Math.max(0, snapshot.position.bar));
  const startTick = bars[current]?.startTick ?? 0;
  const endTick = bars[Math.min(last, current + RIBBON_BARS - 1)]?.endTick ?? piece.timeline.endTick;
  const ribbon = stable.ribbon(piece.timeline, startTick, endTick, snapshot.transport.loop, Math.max(0, snapshot.position.tick));
  return <TabRibbon ribbon={ribbon} size={RIBBON_SIZE} title="Tab ribbon" />;
}

/** Fps, audio-to-visual offset, bar, beat, tick, transport state, clock mode and the device latency estimate. */
export function Readouts({ runtime, piece }: ViewProps) {
  const snapshot = useRuntimeSnapshot(runtime);
  const vm = transportVM(snapshot.transport, snapshot.position, piece.timeline);
  const state = snapshot.calibrating ? "calibrating" : snapshot.playing ? "playing" : "paused";
  const latencyMs = deviceOutputLatency(getAudio().ctx) * 1000;
  const rows: [string, string, string][] = [
    ["fps", "Frames per second", snapshot.fps.toFixed(1)],
    ["offset", "Audio to visual offset (ms)", snapshot.offsetMs.toFixed(1)],
    ["bar", "Bar", String(vm.bar)],
    ["bar-count", "Bars in the piece", String(vm.barCount)],
    ["beat", "Beat", snapshot.position.beat.toFixed(2)],
    ["tick", "Tick", String(Math.round(snapshot.position.tick))],
    ["group", "Group", String(snapshot.transport.group)],
    ["state", "Transport", state],
    ["clock", "Clock mode", vm.clockMode],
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
