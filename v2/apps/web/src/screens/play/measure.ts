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
  // The element as last drawn: a screen that comes back (from Stand view) has a new one, and the one that is gone measures 0.
  const [el, setEl] = useState<T | null>(null);
  useLayoutEffect(() => setEl(ref.current));
  useLayoutEffect(() => {
    if (el === null) return undefined;
    const read = (): void => {
      const next = { width: el.clientWidth, height: el.clientHeight };
      setSize((last) => (last.width === next.width && last.height === next.height ? last : next));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return [ref, size];
}

/**
 * The height that takes up the rest of the window from the top of `ref` on,
 * whatever the shell puts above it: the screen's own minimum height, so that
 * the neck can take what is left; `windowHeight` is the shell's. Undefined until measured. The third value
 * is the height of the shell's bar of places where it lies over the bottom of
 * the window (on a phone), and 0 where it does not.
 */
export function useRestOfWindow<T extends HTMLElement>(windowHeight: number): [RefObject<T | null>, number | undefined, number] {
  const ref = useRef<T>(null);
  const [height, setHeight] = useState<number | undefined>(undefined);
  const [bar, setBar] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = (): void => {
      const own = getComputedStyle(el);
      const parent = el.parentElement === null ? null : getComputedStyle(el.parentElement);
      // What the shell keeps clear below the screen, less what the screen takes back.
      const below = (parent === null ? 0 : parseFloat(parent.paddingBottom) || 0) + (parseFloat(own.marginBottom) || 0);
      const next = Math.max(0, Math.round(windowHeight - (el.getBoundingClientRect().top + window.scrollY) - below));
      setHeight((last) => (last === next ? last : next));
      // The shell's bar of places, where it lies over the bottom of the window.
      const bar = document.querySelector(".shell-bottom");
      const over = bar === null || getComputedStyle(bar).position !== "sticky" ? 0 : Math.round(bar.getBoundingClientRect().height);
      setBar((last) => (last === over ? last : over));
    };
    read();
    window.addEventListener("resize", read);
    // The page grows when something above the screen appears, and the screen's own box grows when something above it goes (the shell's bar in Stage).
    const watch = new ResizeObserver(read);
    watch.observe(document.body);
    if (el.parentElement !== null) watch.observe(el.parentElement);
    return () => {
      window.removeEventListener("resize", read);
      watch.disconnect();
    };
  }, [windowHeight]);
  return [ref, height, bar];
}

/**
 * The height in pixels, margins included, of the first element of `root` that matches `selector`, read before the
 * first paint and again whenever it changes; 0 while there is none. `watch` is what else makes it appear or go
 * (the elements it is looked for again when it changes).
 */
export function useHeightOf(root: RefObject<HTMLElement | null>, selector: string, watch: unknown): number {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = root.current?.querySelector<HTMLElement>(selector) ?? null;
    if (el === null) {
      setHeight(0);
      return undefined;
    }
    const read = (): void => {
      const style = getComputedStyle(el);
      const next = Math.ceil(el.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0));
      setHeight((last) => (last === next ? last : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [root, selector, watch]);
  return height;
}

/** The transport docks to the bottom of the window only while it takes up no more than this share of it. */
const DOCK_SHARE = 1 / 3;

/**
 * Docks the transport to the bottom of the window while it is small enough
 * (`data-dock="sticky"`), and then has the page scroll clear of it, so that what
 * has the focus is never under it. Where text is enlarged and the transport
 * would cover a third of the window or more, it stays in the flow of the page.
 * It sets attributes and a style by itself: nothing is drawn again. `inWindow`:
 * on a phone, where the transport has its place in the screen's window, it
 * never docks.
 */
export function useDock(ref: RefObject<HTMLElement | null>, present: boolean, windowHeight: number, inWindow = false): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const root = document.documentElement;
    const read = (): void => {
      const height = el.getBoundingClientRect().height;
      // On a phone the transport has its place in the window of the screen, and nothing of the page goes under it.
      const docks = !inWindow && height <= windowHeight * DOCK_SHARE;
      el.dataset.dock = docks ? "sticky" : "flow";
      root.style.scrollPaddingBottom = docks ? `${String(Math.ceil(height))}px` : "";
    };
    read();
    window.addEventListener("resize", read);
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => {
      window.removeEventListener("resize", read);
      watch.disconnect();
      root.style.scrollPaddingBottom = "";
    };
  }, [ref, present, windowHeight, inWindow]);
}
