/**
 * Whether the player has seen what Progress looks like once it is filled. It is shown on the first visit only, and that
 * is kept on this device (kept.ts).
 */

import { createKept } from "./kept";

export type ProgressSeen = "no" | "yes";

export const progressSeen = createKept((text): ProgressSeen => (text === "yes" ? "yes" : "no"));
export const useProgressSeen = progressSeen.use;
