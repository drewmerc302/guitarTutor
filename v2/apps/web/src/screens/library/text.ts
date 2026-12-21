/** Text that came from a file or from the player's own typing, made fit to show. */

/** Longest stretch of one text shown on a row or a line, characters. */
export const SHOWN_CHARS = 160;

/**
 * The text with control, format (bidirectional marks and overrides, zero-width) and
 * line-separator characters taken out, every run of white space turned into one space,
 * combining marks stacked more than three deep cut back, and the length limited to
 * `max` characters with an ellipsis. It stays text: it is never markup or an address.
 */
export function safeText(_text: string, _max: number = SHOWN_CHARS): string {
  throw new Error("not built yet");
}

/** A file size in words: "340 KB", "12.4 MB". */
export function sizeWords(_bytes: number): string {
  throw new Error("not built yet");
}

/** A day written for reading: "20 Dec 2026". Empty when `iso` is not a day. */
export function dayWords(_iso: string | null): string {
  throw new Error("not built yet");
}
