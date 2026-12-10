/**
 * The page's one AudioContext and sink. Created on first use (a runtime is
 * built when the page mounts), resumed on the first gesture by `unlockAudio`.
 * Starts on synthesized buffers and swaps to the generated sample files when
 * they have loaded.
 */

import { createSink, loadSampleSet, synthSampleSet, unlockAudio, type Sink } from "../audio";

export interface AudioEngine {
  ctx: AudioContext;
  sink: Sink;
}

let engine: AudioEngine | undefined;

export function getAudio(): AudioEngine {
  if (engine !== undefined) return engine;
  const ctx = new AudioContext({ latencyHint: "interactive" });
  const sink = createSink(ctx, synthSampleSet(ctx));
  unlockAudio(ctx);
  loadSampleSet(ctx)
    .then((set) => sink.setBuffers(set))
    .catch(() => undefined); // the synthesized set keeps playing
  engine = { ctx, sink };
  return engine;
}
