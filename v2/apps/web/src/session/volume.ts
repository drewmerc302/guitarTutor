/** The one volume of everything the app sounds, 0 to 100, kept on this device (kept.ts). */

import { createKept } from "./kept";

/** As loud as the sink\u0027s own default gain, to within a tenth of a decibel. */
export const DEFAULT_VOLUME = 90;
export const VOLUME_STEP = 5;

/** The sink\u0027s gain for a volume. Squared, so that the low half of the slider is useful in headphones. */
export const volumeGain = (volume: number): number => (volume / 100) ** 2;

/** A kept text as a volume; what makes no sense gives the default. */
export function volumeFrom(text: string | null): number {
  if (text === null || !/^\d{1,3}$/.test(text)) return DEFAULT_VOLUME;
  const value = Number(text);
  return value <= 100 && value % VOLUME_STEP === 0 ? value : DEFAULT_VOLUME;
}

export const volume = createKept(volumeFrom);
export const setVolume = volume.set;
export const useVolume = volume.use;
