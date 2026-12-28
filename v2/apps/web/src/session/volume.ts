/**
 * The one volume of everything the app sounds, 0 to 100. It belongs to this device (its headphones), not to the profile,
 * so it is a small note that browser.ts keeps. It is a store of its own, outside the session's state: dragging it draws again
 * only what shows it.
 */

import { useSyncExternalStore } from "react";

/** As loud as the sink's own default gain, to within a tenth of a decibel. */
export const DEFAULT_VOLUME = 90;
export const VOLUME_STEP = 5;

/** The sink's gain for a volume. Squared, so that the low half of the slider is useful in headphones. */
export const volumeGain = (volume: number): number => (volume / 100) ** 2;

/** A kept text as a volume; what makes no sense gives the default. */
export function volumeFrom(text: string | null): number {
  if (text === null || !/^\d{1,3}$/.test(text)) return DEFAULT_VOLUME;
  const value = Number(text);
  return value <= 100 && value % VOLUME_STEP === 0 ? value : DEFAULT_VOLUME;
}

/** Where the volume is kept: a text, or nothing yet. Neither call throws. */
export interface VolumeNote {
  get(): string | null;
  set(text: string): void;
}

let note: VolumeNote | undefined;
let volume = DEFAULT_VOLUME;
const listeners = new Set<() => void>();

export const getVolume = (): number => volume;

function take(next: number): void {
  volume = next;
  for (const listener of [...listeners]) listener();
}

/** Reads the kept volume, and keeps every later one there. Called as the page's scripts load, before anything can sound. */
export function keepVolumeIn(kept: VolumeNote): void {
  note = kept;
  take(volumeFrom(kept.get()));
}

export function setVolume(next: number): void {
  note?.set(String(next));
  take(next);
}

export function subscribeVolume(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useVolume = (): number => useSyncExternalStore(subscribeVolume, getVolume, getVolume);
