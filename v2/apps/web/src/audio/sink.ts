/**
 * The audio sink (WP-41 stub: the implementation lands in the next commit).
 */

import type { AudioEvent, FretEventId } from "@gt/contracts";
import type { SampleSet } from "./samples";

/** Seconds between the starts of successive notes of a strum. */
export const STRUM_SPREAD_SECONDS = 0.02;

/** Options of {@link createSink}. */
export interface SinkOptions {
  destination?: AudioNode;
  gain?: number;
}

/** Options of {@link Sink.schedule}. */
export interface ScheduleOptions {
  strumIndexOf?: (eventId: FretEventId) => number | undefined;
}

/** A sink bound to one audio context. */
export interface Sink {
  readonly output: GainNode;
  schedule(events: readonly AudioEvent[], origin: number, options?: ScheduleOptions): void;
  stopAll(atCtxTime?: number): void;
  cancelAfter(ctxTime: number): void;
  setGain(value: number, atCtxTime?: number): void;
  setBuffers(buffers: SampleSet): void;
}

export function createSink(ctx: BaseAudioContext, buffers: SampleSet, opts: SinkOptions = {}): Sink {
  void ctx;
  void buffers;
  void opts;
  throw new Error("not implemented");
}
