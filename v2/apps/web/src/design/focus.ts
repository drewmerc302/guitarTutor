/** What Tab stops at. Of a set of radio buttons that is only the chosen one. */
const STOPS = "a[href], button, input:not([type=radio]:not(:checked)), select, textarea, summary, [tabindex]";

const isStop = (el: HTMLElement): boolean => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0;

/** The elements inside `el` that Tab stops at, in order. */
export function tabStops(el: Element): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>(STOPS)].filter(isStop);
}

/** True when Tab stops anywhere inside `el`. It looks no further than the first: measuring every row of a long list takes seconds. */
export function hasTabStop(el: Element): boolean {
  return [...el.querySelectorAll<HTMLElement>(STOPS)].some(isStop);
}
