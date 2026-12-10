import { useSyncExternalStore } from "react";

export type Route =
  | { readonly kind: "harness" }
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
  if (path === "" || path === "/") return { kind: "harness" };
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

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

const snapshot = (): string => window.location.hash;

/** The current route, re-rendering on `hashchange`. */
export function useRoute(): Route {
  // Subscribe to the raw hash string (stable between changes), then parse.
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseRoute(hash);
}
