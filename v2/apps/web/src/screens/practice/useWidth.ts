import { useLayoutEffect, useRef, useState, type RefObject } from "react";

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
