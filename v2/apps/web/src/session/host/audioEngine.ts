/**
 * The page's one AudioContext and sink. Created on first use (a runtime is
 * built when the page mounts), resumed on the first gesture by `unlockAudio`.
 * Starts on synthesized buffers and swaps to the generated sample files when
 * they have loaded; {@link sampleStatus} says which is playing.
 */

import { createSink, loadSampleSet, synthClicks, synthSampleSet, unlockAudio, type SampleSet, type Sink } from "../../audio";
import { clickSound } from "../clickSound";
import { balance, balanceGains } from "../balance";
import { guitarFinish } from "../guitarFinish";
import { volume, volumeGain } from "../volume";

export interface AudioEngine {
  ctx: AudioContext;
  sink: Sink;
  /** The recorded guitar, bass and drums, or the made ones where they could not be loaded. */
  sounds: Promise<SampleSet>;
}

/** Which sounds the sink plays: the synthesized set while the files load, then the files, or the synthesized set for good if they could not be loaded. */
export type SampleStatus = "loading" | "loaded" | "fallback";

let engine: AudioEngine | undefined;
let status: SampleStatus = "loading";
const listeners = new Set<() => void>();

function setStatus(next: SampleStatus): void {
  status = next;
  for (const listener of [...listeners]) listener();
}

export function getAudio(): AudioEngine {
  if (engine !== undefined) return engine;
  const ctx = new AudioContext({ latencyHint: "interactive" });
  // In force before the first sound, and followed from then on.
  const sink = createSink(ctx, synthSampleSet(ctx), { gain: volumeGain(volume.get()) });
  volume.subscribe(() => sink.setGain(volumeGain(volume.get())));
  const giveBalance = (): void => sink.setBalance(balanceGains(balance.get()));
  giveBalance();
  balance.subscribe(giveBalance);
  const giveClicks = (): void => sink.setClicks(synthClicks(ctx, clickSound.get()));
  giveClicks();
  clickSound.subscribe(giveClicks);
  const giveFinish = (): void => sink.setAmp(guitarFinish.get() === "amp");
  giveFinish();
  guitarFinish.subscribe(giveFinish);
  unlockAudio(ctx);
  const sounds = loadSampleSet(ctx);
  sounds
    .then((set) => {
      sink.setBuffers(set);
      setStatus(set.source === "samples" ? "loaded" : "fallback");
      if (set.source !== "samples") console.warn("audio: the recorded guitar could not be loaded, a made one plays", set.reason);
    })
    .catch(() => setStatus("fallback")); // the synthesized set keeps playing
  engine = { ctx, sink, sounds };
  return engine;
}

/** For `useSyncExternalStore`: the sample status and its subscription. */
export const sampleStatus = (): SampleStatus => status;
export function subscribeSampleStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
