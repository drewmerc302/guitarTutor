/** Links to an Explore or Practice state. */

import type { AppState } from "@gt/contracts";
import { decodeState, encodeState } from "@gt/persistence";
import { playableInstrument, refuse, type Core } from "./core";
import type { Outcome } from "./types";

/** Makes the link and puts it on the clipboard; the link comes back even when the clipboard refuses. */
export async function copyLink(core: Core, screen: "explore" | "practice", state: AppState): Promise<Outcome & { link?: string }> {
  const code = encodeState(state);
  if (!code.ok) return refuse(code.reason, "This is too much to put in a link.");
  const link = core.deps.linkTo(screen, code.value);
  try {
    await core.deps.copyText(link);
  } catch {
    return { ...refuse("no-clipboard", "The browser did not let the link be copied. Select it and copy it yourself."), link };
  }
  core.showToast("Link copied");
  return { ok: true, link };
}

/**
 * What a link describes on top of `current`; refused when none of it can be read. Its tuning and capo are borrowed:
 * a link can come from anybody, and opening one must not change what the player has saved.
 */
export function readLink(core: Core, code: string, current: AppState): { ok: true; state: AppState; note: string | null } | Extract<Outcome, { ok: false }> {
  const { state, warnings } = decodeState(code, current);
  if (code === "" || warnings.some((w) => w.code !== "invalid-field")) return refuse("bad-link", "This link is damaged, so nothing was changed.");
  const instrument = playableInstrument(state.tuning, state.capo);
  if (instrument !== undefined) core.borrowInstrument(instrument);
  return { ok: true, state, note: warnings.length === 0 && instrument !== undefined ? null : "Part of this link could not be read. The rest is shown." };
}
