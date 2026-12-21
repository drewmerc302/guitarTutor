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

/** A file size in words: "340 KB", "12.4 MB". */
export function sizeWords(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1000) return bytes === 1 ? "1 byte" : `${String(bytes)} bytes`;
  const [value, unit] = bytes < 1e6 ? [bytes / 1e3, "KB"] : [bytes / 1e6, "MB"];
  return `${String(Number(value.toFixed(1)))} ${unit}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** A day written for reading: "20 Dec 2026". Empty when `iso` is not a day. */
export function dayWords(iso: string | null): string {
  const found = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (found === null) return "";
  const [year, month, day] = [Number(found[1]), Number(found[2]), Number(found[3])];
  const month0 = MONTHS[month - 1];
  if (month0 === undefined || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return "";
  return `${String(day)} ${month0} ${String(year)}`;
}
