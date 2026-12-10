/**
 * Sample loading (WP-41 stub: the implementation lands in the next commit).
 */

import type { DrumPiece } from "@gt/contracts";

/** The decoded sounds a sink plays. */
export interface SampleSet {
  plucks: { midi: number; buffer: AudioBuffer }[];
  clicks: { accent: AudioBuffer; normal: AudioBuffer };
  drums: Record<DrumPiece, AudioBuffer>;
  dead: AudioBuffer;
  source: "samples" | "synth";
}

/** Options of {@link loadSampleSet}. */
export interface LoadOptions {
  baseUrl?: string;
  fetch?: (url: string) => Promise<Response>;
}

export function nearestSampleMidi(
  midi: number,
  available: readonly number[] = [],
): { sampleMidi: number; shift: number } {
  void midi;
  void available;
  throw new Error("not implemented");
}

export function synthSampleSet(ctx: BaseAudioContext): SampleSet {
  void ctx;
  throw new Error("not implemented");
}

export async function loadSampleSet(ctx: BaseAudioContext, opts: LoadOptions = {}): Promise<SampleSet> {
  void ctx;
  void opts;
  throw new Error("not implemented");
}
