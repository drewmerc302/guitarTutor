/** Links to an Explore or Practice state. */

import type { AppState } from "@gt/contracts";
import { decodeState, encodeState } from "@gt/persistence";
import { refuse, type Core } from "./core";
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

/** What a link describes on top of `current`; refused when none of it can be read. */
export function readLink(code: string, current: AppState): { ok: true; state: AppState; note: string | null } | Extract<Outcome, { ok: false }> {
  const { state, warnings } = decodeState(code, current);
  if (code === "" || warnings.some((w) => w.code !== "invalid-field")) return refuse("bad-link", "This link is damaged, so nothing was changed.");
  return { ok: true, state, note: warnings.length === 0 ? null : "Part of this link could not be read. The rest is shown." };
}
