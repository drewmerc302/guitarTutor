import { useSyncExternalStore } from "react";
import { contrastRatio as contrastOf, multiply, screenTint, type Hex } from "./color";
import { DEFAULT_THEME, themes, type Theme, type ThemeId } from "./themes";

/** Rule weights in pixels, as the neck draws them and as a look of weight 1 has them. */
export const rule = { hair: 1, edge: 1.5, fine: 2, plain: 3, heavy: 5, block: 10 } as const;

/** Faded text: ink at a 68% screen, or as much more as it takes to be read on a control under the pointer (4.5). */
function fadedInk(ink: Hex, paper: Hex, hover: Hex): Hex {
  let coverage = 0.68;
  while (coverage < 1 && contrastOf(screenTint(ink, paper, coverage), hover) < 4.5) coverage += 0.02;
  return screenTint(ink, paper, Math.min(1, coverage));
}

/** Everything the stylesheets and drawings read, worked out from one look. Each is `--op-<name>` on the page. */
export function themeColors(t: Theme) {
  const hover = screenTint(t.ink, t.background, 0.11);
  /** Unless the look says otherwise, what the second gives over the first. */
  const finger4 = t.finger4 ?? multiply(t.finger2, t.finger1);
  return {
    paper: t.background,
    ink: t.ink,
    yellow: t.chordNote ?? t.finger1,
    cyan: t.scaleNote ?? t.finger2,
    green: t.thirdShape ?? finger4,
    finger1: t.finger1,
    finger2: t.finger2,
    finger3: t.finger3,
    finger4,
    now: t.highlight,
    /** The pattern just left, disabled text. */
    faded: fadedInk(t.ink, t.background, hover),
    /** Ink at a 14% screen: inlays, the open column, the shade under a position. Never text. */
    quiet: screenTint(t.ink, t.background, 0.14),
    /** Ink at an 11% screen: a control under the pointer. Faded text on it still reads (4.6, a11y finding 4). Never text. */
    hover,
    /** Ink at a 7% screen: the fill of a field, which opens a list or takes typing (UX-01a). Never text. */
    tint: screenTint(t.ink, t.background, 0.07),
    bar: t.bar,
    "bar-ink": t.barText,
    "bar-mark": t.barMark,
    "rail-bg": t.side,
    "rail-ink": t.sideText,
    "rail-head": t.sideAccent,
    "rail-faded": t.sideFaded,
    "rail-rule": t.sideAccent,
    head: t.heading,
    on: t.chosen,
    "on-ink": t.chosenText,
    "on-edge": t.sideAccent,
    go: t.go,
    "go-ink": t.goText,
  } satisfies Record<string, Hex>;
}

export type ColorName = keyof ReturnType<typeof themeColors>;

/** A color as a drawing uses it: the look's own at the time it is painted, so that a drawing follows a change of look by itself. */
export type Paint = `var(--op-${string})`;
export type Color = Hex | Paint;

const isDark = (t: Theme): boolean => contrastOf(t.background, "#000000") < contrastOf(t.background, "#ffffff");

/** The custom properties of a look, colors and style. */
export function themeVars(t: Theme): Record<`--op-${string}`, string> {
  const dark = isDark(t);
  return {
    ...Object.fromEntries(Object.entries(themeColors(t)).map(([name, hex]) => [`--op-${name}`, hex])),
    ...Object.fromEntries(Object.entries(rule).map(([name, px]) => [`--op-rule-${name}`, `${String(name === "hair" ? px : Math.max(1, px * t.lines))}px`])),
    /** What darkens the page behind a sheet. */
    "--op-shade": dark ? "#000000" : t.ink,
    "--op-scheme": dark ? "dark" : "light",
    /** How the highlight is printed over the tab, so that the numbers under it still read. */
    "--op-now-blend": dark ? "screen" : "multiply",
    "--op-corner": `${String(t.corners)}px`,
    "--op-shadow": `${String(t.shadow)}px`,
    "--op-font-display": t.titleFont,
    "--op-font-text": t.textFont,
  };
}

/** Every text and its background, with the least contrast it needs (WCAG AA: 4.5, and 3 for the large labels on the notes). */
const PRINTED: readonly (readonly [what: string, text: ColorName, ground: ColorName, least: number])[] = [
  ["Text on the page", "ink", "paper", 4.5],
  ["Faded text on the page", "faded", "paper", 4.5],
  ["Faded text under the pointer", "faded", "hover", 4.5],
  ["Section titles", "head", "paper", 4.5],
  ["Text on the highlight", "ink", "now", 4.5],
  ["Text on Start and Play", "go-ink", "go", 4.5],
  ["The picking line on the neck", "go", "paper", 3],
  ["A chosen option", "on-ink", "on", 4.5],
  ["Text in the top bar", "bar-ink", "bar", 4.5],
  ["The mark in the top bar", "bar-mark", "bar", 3],
  ["Text in the side column", "rail-ink", "rail-bg", 4.5],
  ["Faded text in the side column", "rail-faded", "rail-bg", 4.5],
  ["Titles in the side column", "rail-head", "rail-bg", 4.5],
  ["The label of a root", "paper", "ink", 3],
  ["The label on a first finger note", "ink", "finger1", 3],
  ["The label on a second finger note", "ink", "finger2", 3],
  ["The label on a third finger note", "ink", "finger3", 3],
  ["The label on a fourth finger note", "ink", "finger4", 3],
  ["The label on a chord note", "ink", "yellow", 3],
  ["The label on a scale note", "ink", "cyan", 3],
  ["The label on the third shape", "ink", "green", 3],
];

/** What would be hard to read in this look, in words. */
export function hardToRead(t: Theme): string[] {
  const colors = themeColors(t);
  return PRINTED.filter(([, text, ground, least]) => contrastOf(colors[text], colors[ground]) < least).map(([what]) => what);
}

/** The look in use: one of the list, with what the player changed in it while trying looks. */
export interface Look {
  readonly id: ThemeId;
  readonly changes: Partial<Theme>;
  /** The panel for trying looks is open. */
  readonly trying: boolean;
}

const HEX = /^#[0-9a-f]{6}$/i;
const isId = (id: unknown): id is ThemeId => typeof id === "string" && Object.hasOwn(themes, id);

/** The changes in `raw` a look can have: a color for a color, a number for a number. */
function changesIn(raw: unknown): Partial<Theme> {
  if (typeof raw !== "object" || raw === null) return {};
  const like: Theme = { finger4: "#000000", ...themes[DEFAULT_THEME] };
  return Object.fromEntries(
    Object.entries(raw).filter(([key, value]) => {
      const was = Object.hasOwn(like, key) ? like[key as keyof Theme] : undefined;
      if (typeof was === "number") return typeof value === "number" && value >= 0 && value <= 40;
      return typeof was === "string" && was.startsWith("#") && typeof value === "string" && HEX.test(value);
    }),
  );
}

/** What was kept from the last visit; `?look=night` in the address shows a look without keeping it. */
export function readLook(kept: string | null, search = ""): Look {
  const asked = new URLSearchParams(search).get("look");
  if (isId(asked)) return { id: asked, changes: {}, trying: false };
  try {
    const raw = JSON.parse(kept ?? "null") as { id?: unknown; changes?: unknown; trying?: unknown } | null;
    if (raw !== null && isId(raw.id)) return { id: raw.id, changes: changesIn(raw.changes), trying: raw.trying === true };
  } catch {
    // Not ours, or cut short: the look of a first visit.
  }
  return { id: DEFAULT_THEME, changes: {}, trying: false };
}

let look: Look = { id: DEFAULT_THEME, changes: {}, trying: false };
let keep: { set(text: string): void } | undefined;
const listeners = new Set<() => void>();

export const currentLook = (): Look => look;
export const lookTheme = ({ id, changes }: Look): Theme => ({ ...themes[id], ...changes });

function paint(): void {
  if (typeof document === "undefined") return;
  const theme = lookTheme(look);
  for (const [name, value] of Object.entries(themeVars(theme))) document.documentElement.style.setProperty(name, value);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.bar);
}

/** Changes the look at once, on every page, and keeps it for the next visit. */
export function setLook(change: Partial<Look>): void {
  look = { ...look, ...change };
  paint();
  keep?.set(JSON.stringify(look));
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useLook(): Look {
  return useSyncExternalStore(subscribe, currentLook, currentLook);
}

/** The color a paint stands for in the look in use. */
export function hexOf(c: Color): Hex {
  if (c.startsWith("#")) return c as Hex;
  const name = c.slice("var(--op-".length, -1);
  const found = (themeColors(lookTheme(look)) as Record<string, Hex | undefined>)[name];
  if (found === undefined) throw new Error(`${c} is not a color of the look`);
  return found;
}

/** WCAG contrast ratio of two colors in the look in use, 1 to 21, in either order. */
export const contrastRatio = (a: Color, b: Color): number => contrastOf(hexOf(a), hexOf(b));

/** Takes the look of the last visit, or the one the address asks for, and keeps every later one in `note`. */
export function keepLook(note: { get(): string | null; set(text: string): void }, search: string): void {
  keep = note;
  look = readLook(note.get(), search);
  paint();
}

// On the page before anything is drawn, wherever the design is used.
paint();
