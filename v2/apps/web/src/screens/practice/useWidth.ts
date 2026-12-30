import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { useDensity } from "../../design";

/** The width in pixels of an element, kept up to date. `initial` stands in until it has been drawn. */
export function useWidth<E extends HTMLElement>(initial = 640): [RefObject<E | null>, number] {
  const ref = useRef<E>(null);
  const [width, setWidth] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const read = (): void => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setWidth(w);
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);
  return [ref, width];
}

/** Windows lower than this (pixels) are short (J78): the tab is trimmed, the strings are closer, the page's own chrome gives up its air. */
export const SHORT = 720;

/** The window's width in pixels, kept up to date. */
export function useWindowWidth(): number {
  const [width, setWidth] = useState(() => (typeof window === "undefined" ? 1024 : window.innerWidth));
  useLayoutEffect(() => {
    const read = (): void => setWidth(window.innerWidth);
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return width;
}

/** Wider than this (rem) the choices have a column beside the page; narrower they are a band over it (explore.css). */
const COLUMN_FROM = 56;

/** The column goes by the text size too, which the window says nothing of: a strip that is as wide as the limit tells of both. */
function watchColumn(listener: () => void): () => void {
  const strip = document.createElement("div");
  strip.style.cssText = `position: fixed; visibility: hidden; width: ${String(COLUMN_FROM)}rem; height: 0`;
  document.body.append(strip);
  const watcher = new ResizeObserver(listener);
  watcher.observe(strip);
  window.addEventListener("resize", listener);
  return () => {
    watcher.disconnect();
    window.removeEventListener("resize", listener);
    strip.remove();
  };
}

const hasColumn = (): boolean => window.innerWidth > COLUMN_FROM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** Whether the column beside the page is the thin one: on touch, where fingers need large controls and a tablet has no room for a wide one. */
export function useThin(): boolean {
  const column = useSyncExternalStore(watchColumn, hasColumn, () => false);
  return useDensity() === "touch" && column;
}

/** Whether the window is lower than `SHORT`, kept up to date. */
export function useShort(): boolean {
  const [short, setShort] = useState(() => typeof window !== "undefined" && window.innerHeight < SHORT);
  useLayoutEffect(() => {
    const read = (): void => setShort(window.innerHeight < SHORT);
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  return short;
}
