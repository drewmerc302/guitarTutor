/** What every click of the app sounds like, the count-in with it, kept on this device (kept.ts). */

import type { ClickSound } from "../audio";
import { createKept } from "./kept";

export type { ClickSound };

export const CLICK_SOUNDS: readonly { value: ClickSound; label: string }[] = [
  { value: "click", label: "Click" },
  { value: "wood", label: "Wood block" },
  { value: "chime", label: "Chime" },
  { value: "drum", label: "Drum" },
  { value: "snare", label: "Snare" },
];

/** A kept text as a sound; what makes no sense gives the click. */
export const clickSoundFrom = (text: string | null): ClickSound => CLICK_SOUNDS.find((s) => s.value === text)?.value ?? "click";

export const clickSound = createKept<ClickSound>(clickSoundFrom);
export const useClickSound = clickSound.use;
