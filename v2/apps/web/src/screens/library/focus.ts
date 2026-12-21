import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Finds the element to take the focus, once the page shows what a command has just changed. */
export type FocusTarget = (root: HTMLElement) => HTMLElement | null | undefined;

/** How long a focus is waited for: the thing it is for should show within a few drawings, ms. */
const GIVE_UP_MS = 1500;

/**
 * Puts the focus on something that does not exist yet: the row an item has just
 * become, the Undo of what was just deleted. `focusSoon` is called when the command
 * is done; the target is looked for in `root` after each drawing until it is found,
 * and given up on after a moment so that a late arrival does not take the focus.
 */
export function useFocusSoon(root: RefObject<HTMLElement | null>): (target: FocusTarget) => void {
  const wanted = useRef<{ find: FocusTarget; until: number } | null>(null);
  const [, setTurn] = useState(0);
  // After every drawing: it costs nothing while nothing is wanted.
  useLayoutEffect(() => {
    const want = wanted.current;
    const box = root.current;
    if (want === null || box === null) return;
    if (performance.now() > want.until) {
      wanted.current = null;
      return;
    }
    const found = want.find(box);
    if (found === null || found === undefined) return;
    wanted.current = null;
    found.focus();
  });
  return useCallback((target) => {
    wanted.current = { find: target, until: performance.now() + GIVE_UP_MS };
    setTurn((n) => n + 1);
  }, []);
}

/** The first thing inside `root` that `selector` finds, as an element that can take the focus. */
export function pick(root: HTMLElement, selector: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(selector);
}
