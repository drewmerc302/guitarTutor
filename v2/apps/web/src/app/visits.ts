/** Counts the visits to the public site, through Vercel Web Analytics: which page, never what is on it. No cookie, and nothing of the player's own. */

import { inject, pageview } from "@vercel/analytics";

/** The one address that counts. A copy served from anywhere else sends nothing. */
const COUNTED = "guitar.drewmerc.com";

let last: string | null = null;

/**
 * Counts a page by its name in the app ("practice/scales"), once until another one is shown. The names are the pages of the app only:
 * a shared link has what was set up in its address, so the address itself is never sent. The script's own counting is off, since it
 * does not see the part of an address after the "#".
 */
export function countPage(place: string): void {
  if (window.location.hostname !== COUNTED) return;
  const page = `/${place.replace(/\/$/, "")}`;
  if (page === last) return;
  if (last === null) inject({ mode: "production", disableAutoTrack: true, beforeSend: (event) => ({ ...event, url: `${window.location.origin}${last ?? "/"}` }) });
  last = page;
  pageview({ route: page, path: page });
}
