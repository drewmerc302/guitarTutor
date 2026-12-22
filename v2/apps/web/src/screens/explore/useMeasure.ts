import { useEffect, useState, type RefObject } from "react";

/** The width of an element, as it is laid out; `fallback` until it is measured (and when there is nothing to measure, as when rendered on a server). */
export function useWidth(ref: RefObject<Element | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const measure = (): void => setWidth(Math.max(1, Math.floor(el.clientWidth)));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}
