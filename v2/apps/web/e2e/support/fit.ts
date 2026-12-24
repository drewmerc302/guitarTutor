/**
 * The fit rule of 04 section 3.1 (CX-01a to CX-09), with the text rule of
 * section 3.2 (DX-01, DX-02): from 1000 x 510 up, what you play from (the neck,
 * the tab where the screen has one, and the play controls) ends inside the
 * window with no page scroll needed. The music's own labels (fret numbers, tab
 * digits, marker labels: the text of the neck and the tab) are no smaller than
 * 16 x S px; the chrome's text (the controls) has the fixed sizes of its
 * density, whatever the window: control text at least 14 px with a mouse and 16
 * on touch, captions and headers at least 12. Screen specs call `fitOf` after
 * they have put their screen in the state they judge; `scaleOf` reads S as the
 * app applies it.
 */

import type { Page } from "@playwright/test";

/** The three parts, as selectors. A screen without a tab leaves `tab` out; a part that is not on the page is reported as absent. */
export interface FitParts {
  neck?: string | undefined;
  tab?: string | undefined;
  controls?: string | undefined;
}

/** What the screens have in common: the neck's drawing, the tab ribbon, the transport. */
export const DEFAULT_PARTS: Required<FitParts> = {
  neck: 'svg[data-neck="overprint"]',
  tab: ".op-ribbon",
  controls: ".play-transport, .practice-transport, [data-part='transport']",
};

/** The least sizes of chrome text by density (DX-02): the text of a control, and any other text (a caption, a header). */
export const CHROME_TEXT = {
  mouse: { control: 14, other: 12 },
  touch: { control: 16, other: 12 },
} as const;

export interface PartFit {
  /** Whether the part is on the page and drawn. */
  present: boolean;
  /** Where it ends and starts, in window pixels (the page scroll is not counted: a part below the fold has a bottom past the window). */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** Ends inside the window, from the first screen of the page. */
  inside: boolean;
}

export interface FitReport {
  width: number;
  height: number;
  /** The UI scale the app applied: the custom property on the root. */
  scale: number;
  /** The chrome's density: the root's `data-density`, else the pointer. */
  density: "mouse" | "touch";
  /** The page scrolls up or down: its content is taller than the window. */
  scrollsDown: boolean;
  /** The page scrolls sideways. */
  scrollsAcross: boolean;
  parts: Record<"neck" | "tab" | "controls", PartFit | undefined>;
  /** Text in the three parts drawn smaller than its rule allows, as "text: size": the music under 16 x S px, the chrome under its density's size. */
  smallText: string[];
  /** The least size each line of `smallText` was held to, in the same order. */
  smallTextLeast: number[];
}

/** S as the page applies it (`--op-s` on the root), 1 where the app has not set it. */
export async function scaleOf(page: Page): Promise<number> {
  return page.evaluate(() => Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1);
}

/** Measures the three parts on the page as it is now. Scroll the page to its top first if it is scrolled. */
export async function fitOf(page: Page, parts: FitParts = {}): Promise<FitReport> {
  const selectors = { ...DEFAULT_PARTS, ...parts };
  return page.evaluate(
    ({ sel, chromeText }) => {
      const scale = Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1;
      const forced = document.documentElement.getAttribute("data-density");
      const density: "mouse" | "touch" = forced === "touch" || forced === "mouse" ? forced : window.matchMedia("(pointer: coarse), (any-pointer: coarse) and (hover: none)").matches ? "touch" : "mouse";
      const music = 16 * scale;
      const chrome = chromeText[density];
      const w = window.innerWidth;
      const h = window.innerHeight;
      const seen = (el: Element): boolean => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const small = new Map<string, number>();
      const part = (selector: string | undefined, isMusic: boolean): PartFit | undefined => {
        if (selector === undefined) return undefined;
        const els = [...document.querySelectorAll(selector)].filter((el) => seen(el) && el.getBoundingClientRect().width > 0);
        if (els.length === 0) return { present: false, top: 0, bottom: 0, left: 0, right: 0, inside: false };
        let top = Infinity;
        let bottom = -Infinity;
        let left = Infinity;
        let right = -Infinity;
        for (const el of els) {
          const r = el.getBoundingClientRect();
          top = Math.min(top, r.top);
          bottom = Math.max(bottom, r.bottom);
          left = Math.min(left, r.left);
          right = Math.max(right, r.right);
          // Text: HTML by its computed size, SVG by its size as drawn (the drawing's own scale included).
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const text = node.textContent?.trim() ?? "";
            const host = node.parentElement;
            if (text === "" || host === null || !seen(host) || host.closest("[aria-hidden='true']") !== null) continue;
            let px = Number.parseFloat(getComputedStyle(host).fontSize);
            const svg = host.closest("svg");
            if (svg !== null && host instanceof SVGGraphicsElement) {
              const m = host.getScreenCTM();
              if (m !== null) px *= Math.hypot(m.a, m.b);
            }
            // The neck and the tab are music; the controls are chrome, a control's own words held to the control size.
            const least = isMusic ? music : host.closest("[data-control]") !== null ? chrome.control : chrome.other;
            if (px < least - 0.01) small.set(`${text.slice(0, 20)}: ${(Math.round(px * 10) / 10).toString()}`, least);
          }
        }
        return { present: true, top, bottom, left, right, inside: top >= -0.5 && bottom <= h + 0.5 && left >= -0.5 && right <= w + 0.5 };
      };
      const doc = document.documentElement;
      return {
        width: w,
        height: h,
        scale,
        density,
        scrollsDown: Math.max(doc.scrollHeight, document.body.scrollHeight) > h + 1,
        scrollsAcross: Math.max(doc.scrollWidth, document.body.scrollWidth) > w + 1,
        parts: { neck: part(sel.neck, true), tab: part(sel.tab, true), controls: part(sel.controls, false) },
        smallText: [...small.keys()],
        smallTextLeast: [...small.values()],
      };
    },
    { sel: selectors, chromeText: CHROME_TEXT },
  );
}

/** Lines saying what does not fit, for a failing test to print; empty when everything does. */
export function misfits(report: FitReport, expected: readonly ("neck" | "tab" | "controls")[]): string[] {
  const found: string[] = [];
  for (const name of expected) {
    const part = report.parts[name];
    if (part === undefined || !part.present) found.push(`${name}: not on the page`);
    else if (!part.inside) found.push(`${name}: ends at ${Math.round(part.bottom)} px of ${report.height} (${Math.round(part.right)} of ${report.width} across)`);
  }
  if (report.scrollsDown) found.push("the page scrolls down");
  if (report.scrollsAcross) found.push("the page scrolls across");
  report.smallText.forEach((text, i) => found.push(`small text ${text} (least ${String(report.smallTextLeast[i] ?? 16 * report.scale)})`));
  return found;
}

/**
 * The windows every screen is fitted to, each with the pointer it is used with: with a mouse a short window, an upright
 * one, a laptop, the large desk window and a very wide one; on touch the iPads (a mini on its side and upright, an 11
 * inch on its side). Between two of them a layout only stretches: the widths where it changes have tests of their own.
 */
export const WINDOWS = [
  { width: 1000, height: 510, density: "mouse" },
  { width: 744, height: 1000, density: "mouse" },
  { width: 1470, height: 830, density: "mouse" },
  { width: 1920, height: 1460, density: "mouse" },
  { width: 3840, height: 1460, density: "mouse" },
  { width: 1000, height: 510, density: "touch" },
  { width: 744, height: 1000, density: "touch" },
  { width: 1194, height: 690, density: "touch" },
] as const;
