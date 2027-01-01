import { useSyncExternalStore } from "react";
import type { BasicsPage, PracticePlace, Screen, Topic } from "../session";

/** How the harness draws the neck; `wireframe` is the reference renderer. */
export type NeckStyle = "wireframe" | "overprint";

export type Route =
  /** A bare address: it opens on what was left, and on a first visit on the page all practice starts from. */
  | { readonly kind: "bare" }
  | { readonly kind: "screen"; readonly screen: Screen; readonly link: string | undefined; /** The page of Practice; without one it is the page all of them start from. */ readonly topic?: Topic; /** The progressions, opened on the one the player made. */ readonly own?: true; /** Which page of the library: what was saved while practicing, or the songs when left out. */ readonly shelf?: "saved"; /** The page of what was practiced and how it goes. */ readonly progress?: true; /** The page where something is played: the band, the licks or the exercises. */ readonly plays?: PracticePlace; /** A page for who has just begun. */ readonly basics?: BasicsPage; /** The song that is open on the page of the first songs. */ readonly song?: string }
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
/** The pages of Practice where something is played. */
const PLACES: readonly PracticePlace[] = ["jam", "licks", "technique"];
/** The pages of Practice for who has just begun. */
const BASICS: readonly BasicsPage[] = ["first-chords", "first-scales", "how-to-practice", "first-songs"];
/** What a screen was called before: links and bookmarks made then still open. The start page is gone; its choices are on the page all practice starts from. */
const RENAMED: Readonly<Record<string, Screen>> = { explore: "practice", songs: "library", start: "practice" };

/** The same for the pages of Practice: one chord is strummed on the page of the chords. */
const MOVED: Readonly<Record<string, Topic>> = { strumming: "chords" };

/** Pure hash router: never throws, whatever the input. */
export function parseRoute(hash: string): Route {
  const path = hash.startsWith("#") ? hash.slice(1) : hash;
  if (path === "" || path === "/") return { kind: "bare" };
  // The harness alone takes a query: `#/harness?neck=overprint`. Anything else in it is ignored.
  if (path === "/harness" || path.startsWith("/harness?")) {
    return { kind: "harness", neck: new URLSearchParams(path.slice("/harness".length)).get("neck") === "overprint" ? "overprint" : "wireframe" };
  }
  // A leading "/" yields an empty first segment: ["", "reference", ...].
  if (path === "/progress") return { kind: "screen", screen: "practice", link: undefined, progress: true };
  const plays = PLACES.find((p) => path === `/practice/${p}`);
  if (plays !== undefined) return { kind: "screen", screen: "practice", link: undefined, plays };
  if (path === "/saved") return { kind: "screen", screen: "library", link: undefined, shelf: "saved" };
  if (path === "/practice/progressions/own") return { kind: "screen", screen: "practice", link: undefined, topic: "progressions", own: true };
  const [start, first, second, ...more] = path.split("/");
  const basics = first === "practice" ? BASICS.find((b) => b === second) : undefined;
  if (start === "" && basics !== undefined) {
    const [song] = more;
    if (more.length === 0) return { kind: "screen", screen: "practice", link: undefined, basics };
    if (basics === "first-songs" && more.length === 1 && song !== undefined && song !== "") return { kind: "screen", screen: "practice", link: undefined, basics, song: decode(song) };
  }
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

/** The address of a page where something is played. */
export const placeHash = (page: PracticePlace): string => `#/practice/${page}`;

/** The address of a page for who has just begun. */
export const basicsHash = (page: BasicsPage): string => `#/practice/${page}`;

/** The address of the harness with a neck style. */
export const harnessHash = (neck: NeckStyle): string => (neck === "overprint" ? "#/harness?neck=overprint" : "#/harness");

/** What `navigate` sends instead of a `hashchange` while the page is still opening. */
const OPENED = "guitar-tutor-opened";

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener("hashchange", onChange);
  window.addEventListener(OPENED, onChange);
  return () => {
    window.removeEventListener("hashchange", onChange);
    window.removeEventListener(OPENED, onChange);
  };
};

/**
 * Goes to `hash` at once: assigning `location.hash` would tell the page only
 * later, and a controlled input would flick back until then. `replace` leaves
 * no step to go back to. `load` does the same while the page is still opening:
 * nobody has moved, so there is no `hashchange`, on which the shell puts the
 * focus on the heading.
 */
export function navigate(hash: string, how: "push" | "replace" | "load" = "push"): void {
  if (how !== "push") window.history.replaceState(null, "", hash);
  else if (window.location.hash !== hash) window.history.pushState(null, "", hash);
  window.dispatchEvent(how === "load" ? new Event(OPENED) : new HashChangeEvent("hashchange"));
}

const snapshot = (): string => window.location.hash;

/** The current route, re-rendering on `hashchange`. */
export function useRoute(): Route {
  // Subscribe to the raw hash string (stable between changes), then parse.
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseRoute(hash);
}
