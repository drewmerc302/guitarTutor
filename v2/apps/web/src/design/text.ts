/** Text that came from a file or from the player's own typing, made fit to show. */

/** Longest stretch of one text shown on a row or a line, characters. */
export const SHOWN_CHARS = 160;

/** Control (Cc), format (Cf: direction marks and overrides, zero-width characters), and line or paragraph separators. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
const BREAKS = /[\t\n\r\u2028\u2029]/g;
/** More than three combining marks on one letter. */
const STACKED = /(\p{M}{3})\p{M}+/gu;

/**
 * The text with control, format (bidirectional marks and overrides, zero-width) and
 * line-separator characters taken out, every run of white space turned into one space,
 * combining marks stacked more than three deep cut back, and the length limited to
 * `max` characters with an ellipsis. It stays text: it is never markup or an address.
 */
export function safeText(text: string, max: number = SHOWN_CHARS): string {
  const clean = text.replace(BREAKS, " ").replace(UNSAFE, "").replace(/\s+/gu, " ").trim().replace(STACKED, "$1");
  const chars = [...clean];
  return chars.length <= max ? clean : `${chars.slice(0, Math.max(0, max - 1)).join("")}\u2026`;
}
