import { useSyncExternalStore } from "react";
import type { Screen } from "../session";

/** How the harness draws the neck; `wireframe` is the reference renderer. */
export type NeckStyle = "wireframe" | "overprint";

export type Route =
  | { readonly kind: "screen"; readonly screen: Screen; readonly link: string | undefined }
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

/** Pure hash router: never throws, whatever the input. */
export function parseRoute(hash: string): Route {
  const path = hash.startsWith("#") ? hash.slice(1) : hash;
  if (path === "" || path === "/") return { kind: "harness", neck: "wireframe" };
  // The harness alone takes a query: `#/?neck=overprint`. Anything else in it is ignored.
  if (path.startsWith("/?")) return { kind: "harness", neck: new URLSearchParams(path.slice(2)).get("neck") === "overprint" ? "overprint" : "wireframe" };
  const parts = path.split("/");
  // A leading "/" yields an empty first segment: ["", "reference", ...].
  if (parts[0] === "" && parts[1] === "reference") {
    if (parts.length === 2) return { kind: "reference", name: undefined };
    const name = parts[2];
    if (parts.length === 3 && name !== undefined && name !== "") {
      return { kind: "reference", name: decode(name) };
    }
  }
  return { kind: "not-found", path: hash };
}

/** The address of a screen, or of a shared state of it. */
export const screenHash = (screen: Screen, link?: string): string => `#/${screen}${link === undefined ? "" : ""}`;

/** The address of the harness with a neck style. */
export const harnessHash = (neck: NeckStyle): string => (neck === "overprint" ? "#/?neck=overprint" : "#/");

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/** Goes to `hash` at once: assigning `location.hash` would tell the page only later, and a controlled input would flick back until then. */
export function navigate(hash: string): void {
  window.history.pushState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

const snapshot = (): string => window.location.hash;

/** The current route, re-rendering on `hashchange`. */
export function useRoute(): Route {
  // Subscribe to the raw hash string (stable between changes), then parse.
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseRoute(hash);
}
