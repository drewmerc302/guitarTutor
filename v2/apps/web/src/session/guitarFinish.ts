/** Whether the app's guitar is heard as it was recorded or through an amp in a room, kept on this device (kept.ts). */

import { createKept } from "./kept";

export type GuitarFinish = "recorded" | "amp";

export const GUITAR_FINISHES: readonly { value: GuitarFinish; label: string }[] = [
  { value: "recorded", label: "As recorded" },
  { value: "amp", label: "Amp and room" },
];

/** A kept text as a finish; what makes no sense gives the recording. */
export const guitarFinishFrom = (text: string | null): GuitarFinish => (text === "amp" ? "amp" : "recorded");

export const guitarFinish = createKept<GuitarFinish>(guitarFinishFrom);
export const setGuitarFinish = guitarFinish.set;
export const useGuitarFinish = guitarFinish.use;
