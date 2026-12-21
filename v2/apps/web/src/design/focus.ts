/** What Tab stops at. Of a set of radio buttons that is only the chosen one. */
const STOPS = "a[href], button, input:not([type=radio]:not(:checked)), select, textarea, summary, [tabindex]";

/** The elements inside `el` that Tab stops at, in order. */
export function tabStops(el: Element): HTMLElement[] {
  return [...el.querySelectorAll<HTMLElement>(STOPS)].filter((s) => s.tabIndex >= 0 && !s.matches(":disabled") && s.getClientRects().length > 0);
}
