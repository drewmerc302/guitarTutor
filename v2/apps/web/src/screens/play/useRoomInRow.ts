import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * What has a place in the row: the bar field and Bookmark, the row staying one line with them; Bookmark goes to More
 * first. Worked out from the widths of the row's parts, theirs among them also while they are put away (they are laid
 * out for the moment of the reading only), so that the answer does not turn on itself.
 */
export function useRoomInRow(row: RefObject<HTMLDivElement | null>, on: boolean, watch: string): { bar: boolean; mark: boolean } {
  const [bar, setBar] = useState(true);
  const [mark, setMark] = useState(true);
  useLayoutEffect(() => {
    const el = row.current;
    if (!on || el === null) return undefined;
    const read = (): void => {
      const field = el.querySelector<HTMLElement>(":scope > .play-bar-field");
      if (field === null) return;
      const bookmark = el.querySelector<HTMLElement>(":scope > .play-mark-field");
      const away = [field, bookmark].filter((f): f is HTMLElement => f?.hasAttribute("data-out") === true);
      for (const f of away) f.removeAttribute("data-out");
      const style = getComputedStyle(el);
      const gap = parseFloat(style.columnGap) || 0;
      const parts = [...el.children].filter((c) => getComputedStyle(c).display !== "none");
      // The room for the bend gauges takes what is left: it asks for none.
      const need = parts.reduce((sum, c) => sum + (c.classList.contains("play-middle") ? 0 : c.getBoundingClientRect().width), (parts.length - 1) * gap);
      const room = el.getBoundingClientRect().width - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
      const spare = bookmark === null ? 0 : bookmark.getBoundingClientRect().width + gap;
      for (const f of away) f.setAttribute("data-out", "");
      // A hair over wraps: the slack is for the arithmetic only.
      setMark(need <= room + 0.01);
      setBar(need - spare <= room + 0.01);
    };
    read();
    // Read in the next frame: read within the observer's own delivery, the browser reports a loop as the window narrows on touch.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    });
    observer.observe(el);
    for (const part of el.children) observer.observe(part);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [row, on, watch]);
  // What goes to More takes the focus with it: More has it.
  useLayoutEffect(() => {
    const el = row.current;
    if (el === null || ![...el.querySelectorAll(":scope > [data-out]")].some((f) => f.contains(document.activeElement))) return;
    el.querySelector<HTMLElement>('[data-part="more"]')?.focus();
  }, [row, bar, mark]);
  return { bar, mark };
}
