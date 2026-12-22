import { useSyncExternalStore } from "react";

/**
 * The UI scale S (04 section 3.1, CX-09): the factor the music grows by with the window, so that the neck, the tab
 * and the chord charts are never smaller than on an iPad and never balloon. Only the music follows it (section 3.2,
 * DX-01): the chrome has one size on every window, by its density (density.ts). It is the smaller of width / 1200 and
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
 * Puts S on the page as `--op-s`, for the music's stylesheets and drawings to read. The root's font size does not
 * follow it (DX-01): the rem-sized chrome stays one size. No CSS `zoom`, which the browsers do not treat alike.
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

/** S, for the code that lays out the music in pixels (a neck's height, a tab's size); it draws again when S changes. Not for the chrome (DX-01). */
export function useScale(): number {
  return useSyncExternalStore(subscribe, currentScale, () => 1);
}
