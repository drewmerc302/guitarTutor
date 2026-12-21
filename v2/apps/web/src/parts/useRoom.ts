import { useEffect, useState, type RefObject } from "react";

/** The width an element has, as it is laid out; `fallback` until it is measured (and when there is nothing to measure, as on a server). */
export function useRoom(ref: RefObject<Element | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const measure = (): void => setWidth(Math.floor(el.getBoundingClientRect().width));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return width;
}
