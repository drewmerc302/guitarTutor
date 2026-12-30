/** Whether this browser has been told that the site is best as an app, kept on this device (kept.ts): it is told once. */

import { createKept } from "./kept";

export const installAsked = createKept<"yes" | "no">((text) => (text === "yes" ? "yes" : "no"));
export const useInstallAsked = installAsked.use;
export const setInstallAsked = (): void => installAsked.set("yes");
