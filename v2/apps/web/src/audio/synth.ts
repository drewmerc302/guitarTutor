/**
 * Pure sound generators (WP-41 stub: the implementation lands in the next commit).
 */

import type { DrumPiece } from "@gt/contracts";

/** Sample rate of every generated sound. */
export const SAMPLE_RATE = 32000;

/** MIDI notes of the pluck samples. */
export const PLUCK_SAMPLE_MIDIS: readonly number[] = [];

/** Default noise seed. */
export const DEFAULT_SEED = 1;

/** Options of {@link synthPluck}. */
export interface PluckOptions {
  sampleRate?: number;
  seconds?: number;
  seed?: number;
}

export function midiToHz(midi: number): number {
  void midi;
  throw new Error("not implemented");
}

export function pluckSeconds(midi: number): number {
  void midi;
  throw new Error("not implemented");
}

export function synthPluck(midi: number, opts: PluckOptions = {}): Float32Array {
  void midi;
  void opts;
  throw new Error("not implemented");
}

export function synthClick(level: "accent" | "normal", sampleRate: number = SAMPLE_RATE): Float32Array {
  void level;
  void sampleRate;
  throw new Error("not implemented");
}

export function synthDrum(piece: DrumPiece, sampleRate: number = SAMPLE_RATE): Float32Array {
  void piece;
  void sampleRate;
  throw new Error("not implemented");
}

export function synthDeadNoise(sampleRate: number = SAMPLE_RATE): Float32Array {
  void sampleRate;
  throw new Error("not implemented");
}
