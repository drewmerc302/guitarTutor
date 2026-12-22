import { useSyncExternalStore } from "react";

/**
 * The UI scale S (04 section 3.1, CX-09): one factor for everything that has a size, so that the app is never
 * smaller than it is on an iPad and never balloons on a large window. It is the smaller of width / 1200 and
 * height / 830, kept between 1 and 1.8 and rounded down to 0.01; 1 at 1470 x 830 and below.
 */
export const SCALE_MIN = 1;
export const SCALE_MAX = 1.8;
const WIDTH_AT_ONE = 1200;
const HEIGHT_AT_ONE = 830;

export function uiScale(width: number, height: number): number {
  const raw = Math.min(width / WIDTH_AT_ONE, height / HEIGHT_AT_ONE);
  const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Number.isFinite(raw) ? raw : SCALE_MIN));
  // A hair over, so that 1.6 stays 1.6 when the division gives 1.5999999999999999.
  return Math.floor(clamped * 100 + 1e-6) / 100;
}

let current = 1;
const listeners = new Set<() => void>();

/** S as the page has it now: 1 until `watchScale` has measured the window. */
export const currentScale = (): number => current;

/**
 * Puts S on the page as `--op-s`. scale.css turns it into the root font size (a share of the reader's own, so their
 * text size still counts), which the rem-sized type and targets follow; what is sized in pixels reads `--op-s`
 * itself. Neither uses CSS `zoom`, which the browsers do not treat alike.
 */
export function applyScale(scale: number, root: HTMLElement = document.documentElement): void {
  root.style.setProperty("--op-s", String(scale));
  if (scale === current) return;
  current = scale;
  for (const listener of [...listeners]) listener();
}

/** Applies S now and again whenever the window changes size. Returns the function that stops it. */
export function watchScale(win: Window = window): () => void {
  const apply = (): void => applyScale(uiScale(win.innerWidth, win.innerHeight), win.document.documentElement);
  apply();
  win.addEventListener("resize", apply);
  return () => win.removeEventListener("resize", apply);
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** S, for the code that lays out in pixels (a neck's height, a width in the window); it draws again when S changes. */
export function useScale(): number {
  return useSyncExternalStore(subscribe, currentScale, () => 1);
}
