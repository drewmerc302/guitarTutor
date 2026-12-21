// What a player types or pastes, made fit to store. The stored profile is refused as a whole when one
// text in it is too long or a name cannot be used, so every text goes through here on its way in.
import { PROFILE_LIMITS } from "@gt/persistence";

/** Control characters other than tab and line feed, and the marks that turn the direction of the text around them. */
// eslint-disable-next-line no-control-regex -- taking them out is the point
const MISLEADING = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

/** `text` without what could make it read as something else, cut to `max` UTF-16 units but never inside a character. */
export function typed(text: string, max: number): string {
  const clean = text.replace(/\r\n?/g, "\n").replace(MISLEADING, "").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  const last = cut.charCodeAt(max - 1);
  return (last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut).trimEnd();
}

/** Names that mean something to the language itself: the profile's reader refuses them as names of anything. */
const TAKEN: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

/** The name of what was practised; `null` for the few words that cannot be stored as one. */
export function typedFocus(text: string): string | null {
  const name = typed(text, PROFILE_LIMITS.focusChars);
  return TAKEN.has(name) ? null : name;
}

export const LENSES_FULL = `The Library holds ${PROFILE_LIMITS.savedLenses.toLocaleString("en-US")} saved lenses and is full. Delete one to save another.`;
