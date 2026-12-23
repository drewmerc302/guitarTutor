import { useSyncExternalStore } from "react";

/**
 * The chrome's density (04 section 3.2, DX-02): it follows the pointer, not the window. With a mouse or a trackpad
 * (`pointer: fine`) controls are 32 px tall; on touch (`pointer: coarse`, or a touch screen that cannot hover beside a
 * trackpad, as an iPad with a keyboard case: a11y finding 5) 44. scale.css declares the sizes on the root
 * as custom properties; these are the same values for the code that needs them in pixels. `data-density` on the root
 * ("mouse" or "touch") wins over the pointer, for a test or a player who wants the other one.
 */
export type Density = "mouse" | "touch";

/** The sizes of each density, in pixels at a 16 px root: what the stylesheet declares in rem. */
export const DENSITY = {
  mouse: { control: 32, row: 28, text: 14, command: 16, pad: 9, gap: 6, top: 44, rail: 236, chip: 30, large: 32 },
  touch: { control: 44, row: 44, text: 16, command: 18, pad: 12, gap: 8, top: 52, rail: 272, chip: 44, large: 56 },
} as const satisfies Record<Density, Record<string, number>>;

/** The attribute on the root that forces a density. */
export const DENSITY_ATTRIBUTE = "data-density";

/** The media query of the touch density: the same in scale.css. */
export const TOUCH_QUERY = "(pointer: coarse), (any-pointer: coarse) and (hover: none)";

/** The density for an override on the root (`null` when there is none) and whether the pointer is coarse: the override wins when it names one. */
export function densityOf(override: string | null, coarse: boolean): Density {
  if (override === "mouse" || override === "touch") return override;
  return coarse ? "touch" : "mouse";
}

/** The density the page is drawn at now. */
export function currentDensity(doc: Document = document): Density {
  const win = doc.defaultView;
  return densityOf(doc.documentElement.getAttribute(DENSITY_ATTRIBUTE), win?.matchMedia(TOUCH_QUERY).matches ?? false);
}

const subscribe = (listener: () => void): (() => void) => {
  const query = window.matchMedia(TOUCH_QUERY);
  query.addEventListener("change", listener);
  const watch = new MutationObserver(listener);
  watch.observe(document.documentElement, { attributes: true, attributeFilter: [DENSITY_ATTRIBUTE] });
  return () => {
    query.removeEventListener("change", listener);
    watch.disconnect();
  };
};

/** The density, for the code that lays out by it (what folds into More on touch); it draws again when the pointer or the override changes. */
export function useDensity(): Density {
  return useSyncExternalStore(subscribe, () => currentDensity(), () => "mouse");
}
