/**
 * The message that a song has no sound (its file has no timing): shown once a visit for each such song, until the
 * player asks not to see it again, which is kept on this device (kept.ts).
 */

import { createKept } from "./kept";

export type NoSoundTold = "show" | "never";

export const noSoundTold = createKept((text): NoSoundTold => (text === "never" ? "never" : "show"));
export const useNoSoundTold = noSoundTold.use;

export type SilentSongs = "show" | "hide";

/** Whether the list of songs has those without a sound, kept on this device too. */
export const silentSongs = createKept((text): SilentSongs => (text === "hide" ? "hide" : "show"));
export const useSilentSongs = silentSongs.use;

/** The songs it was shown for since the page was loaded. */
const seen = new Set<string>();
export const noSoundSeen = (id: string): boolean => seen.has(id);
export const sawNoSound = (id: string): void => void seen.add(id);
