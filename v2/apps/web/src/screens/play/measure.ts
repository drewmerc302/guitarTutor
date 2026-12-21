import { useLayoutEffect, useRef, useState, type RefObject } from "react";

export interface Measure {
  width: number;
  height: number;
}

/**
 * The size of an element in whole pixels, read before the first paint and again
 * whenever it changes. `initial` is what a first render without a page (a test
 * on the server) sees.
 */
export function useMeasure<T extends HTMLElement>(initial: Measure): [RefObject<T | null>, Measure] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setSize((last) => (last.width === next.width && last.height === next.height ? last : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, size];
}

/**
 * The height that takes up the rest of the window from the top of `ref` on,
 * whatever the shell puts above it: the screen's own minimum height, so that
 * the neck can take what is left. Undefined until measured.
 */
export function useRestOfWindow<T extends HTMLElement>(): [RefObject<T | null>, number | undefined] {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => {
      const below = el.parentElement === null ? 0 : parseFloat(getComputedStyle(el.parentElement).paddingBottom) || 0;
      const next = Math.max(0, Math.round(window.innerHeight - (el.getBoundingClientRect().top + window.scrollY) - below));
      setHeight((last) => (last === next ? last : next));
    };
    read();
    window.addEventListener("resize", read);
    const watch = new ResizeObserver(read);
    watch.observe(document.body);
    return () => {
      window.removeEventListener("resize", read);
      watch.disconnect();
    };
  }, []);
  return [ref, height];
}
