import { useSyncExternalStore } from "react";
import type { Screen, Topic } from "../session";

/** How the harness draws the neck; `wireframe` is the reference renderer. */
export type NeckStyle = "wireframe" | "overprint";

export type Route =
  /** The start page: at a bare address it shows only while nothing has been saved, and after that the screen that was left opens. */
  | { readonly kind: "start"; readonly bare: boolean }
  | { readonly kind: "screen"; readonly screen: Screen; readonly link: string | undefined; /** The page of Practice; without one it is the page all of them start from. */ readonly topic?: Topic; /** The progressions, opened on the one the player made. */ readonly own?: true; /** Which page of the library: what was saved while practicing, or the songs when left out. */ readonly shelf?: "saved" }
  | { readonly kind: "harness"; readonly neck: NeckStyle }
  | { readonly kind: "reference"; readonly name: string | undefined }
  | { readonly kind: "not-found"; readonly path: string };

const decode = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment; // malformed percent-encoding: keep the raw text
  }
};

const SCREENS: readonly Screen[] = ["play", "practice", "library"];
/** The screens whose state fits in a link. */
const LINKED: readonly Screen[] = ["practice"];
/** The pages of Practice, as they are in the address. */
const TOPICS: readonly Topic[] = ["scales", "arpeggios", "triads", "chords", "intervals", "progressions", "songs", "metronome", "keys"];
/** What a screen was called before: links and bookmarks made then still open. */
const RENAMED: Readonly<Record<string, Screen>> = { explore: "practice", songs: "library" };

/** The same for the pages of Practice: one chord is strummed on the page of the chords. */
const MOVED: Readonly<Record<string, Topic>> = { strumming: "chords" };

/** Pure hash router: never throws, whatever the input. */
export function parseRoute(hash: string): Route {
  const path = hash.startsWith("#") ? hash.slice(1) : hash;
  if (path === "" || path === "/") return { kind: "start", bare: true };
  if (path === "/start") return { kind: "start", bare: false };
  // The harness alone takes a query: `#/harness?neck=overprint`. Anything else in it is ignored.
  if (path === "/harness" || path.startsWith("/harness?")) {
    return { kind: "harness", neck: new URLSearchParams(path.slice("/harness".length)).get("neck") === "overprint" ? "overprint" : "wireframe" };
  }
  // A leading "/" yields an empty first segment: ["", "reference", ...].
  if (path === "/saved") return { kind: "screen", screen: "library", link: undefined, shelf: "saved" };
  if (path === "/practice/progressions/own") return { kind: "screen", screen: "practice", link: undefined, topic: "progressions", own: true };
  const [start, first, second, ...more] = path.split("/");
  if (start === "" && more.length === 0) {
    const screen = first !== undefined && Object.hasOwn(RENAMED, first) ? RENAMED[first] : SCREENS.find((s) => s === first);
    if (screen !== undefined && second === undefined) return { kind: "screen", screen, link: undefined };
    const topic = screen === "practice" ? (TOPICS.find((t) => t === second) ?? (second !== undefined && Object.hasOwn(MOVED, second) ? MOVED[second] : undefined)) : undefined;
    if (topic !== undefined) return { kind: "screen", screen: "practice", link: undefined, topic };
    // The code of a link is handed on as it is; the session says what is wrong with a damaged one.
    if (screen !== undefined && second !== "" && LINKED.includes(screen)) return { kind: "screen", screen, link: second };
    if (first === "reference" && second !== "") return { kind: "reference", name: second === undefined ? undefined : decode(second) };
  }
  return { kind: "not-found", path: hash };
}

/** The address of a screen, or of a shared state of it. */
export const screenHash = (screen: Screen, link?: string): string => `#/${screen}${link === undefined ? "" : `/${link}`}`;

/** The address of a page of Practice. */
export const topicHash = (topic: Topic): string => `#/practice/${topic}`;

/** The address of the start page. */
export const startHash = (): string => "#/start";

/** The address of the harness with a neck style. */
export const harnessHash = (neck: NeckStyle): string => (neck === "overprint" ? "#/harness?neck=overprint" : "#/harness");

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/**
 * Goes to `hash` at once: assigning `location.hash` would tell the page only
 * later, and a controlled input would flick back until then. `replace` leaves
 * no step to go back to.
 */
export function navigate(hash: string, how: "push" | "replace" = "push"): void {
  if (how === "replace") window.history.replaceState(null, "", hash);
  else if (window.location.hash !== hash) window.history.pushState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

const snapshot = (): string => window.location.hash;

/** The current route, re-rendering on `hashchange`. */
export function useRoute(): Route {
  // Subscribe to the raw hash string (stable between changes), then parse.
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseRoute(hash);
}
