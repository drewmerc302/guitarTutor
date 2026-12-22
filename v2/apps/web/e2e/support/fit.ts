/**
 * The fit rule of 04 section 3.1 (CX-01a to CX-09): from 1000 x 510 up, what you
 * play from (the neck, the tab where the screen has one, and the play controls)
 * ends inside the window with no page scroll needed, and no text in them is
 * smaller than 16 x S px. Screen specs call `fitOf` after they have put their
 * screen in the state they judge; `scaleOf` reads S as the app applies it.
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
  /** The page scrolls up or down: its content is taller than the window. */
  scrollsDown: boolean;
  /** The page scrolls sideways. */
  scrollsAcross: boolean;
  parts: Record<"neck" | "tab" | "controls", PartFit | undefined>;
  /** Text in the three parts that is drawn smaller than 16 x S px, as "text: size". */
  smallText: string[];
}

/** S as the page applies it (`--op-s` on the root), 1 where the app has not set it. */
export async function scaleOf(page: Page): Promise<number> {
  return page.evaluate(() => Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1);
}

/** Measures the three parts on the page as it is now. Scroll the page to its top first if it is scrolled. */
export async function fitOf(page: Page, parts: FitParts = {}): Promise<FitReport> {
  const selectors = { ...DEFAULT_PARTS, ...parts };
  return page.evaluate((sel) => {
    const scale = Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1;
    const least = 16 * scale;
    const w = window.innerWidth;
    const h = window.innerHeight;
    const seen = (el: Element): boolean => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
    const small: string[] = [];
    const part = (selector: string | undefined): PartFit | undefined => {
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
          if (px < least - 0.01) small.push(`${text.slice(0, 20)}: ${(Math.round(px * 10) / 10).toString()}`);
        }
      }
      return { present: true, top, bottom, left, right, inside: top >= -0.5 && bottom <= h + 0.5 && left >= -0.5 && right <= w + 0.5 };
    };
    const doc = document.documentElement;
    return {
      width: w,
      height: h,
      scale,
      scrollsDown: Math.max(doc.scrollHeight, document.body.scrollHeight) > h + 1,
      scrollsAcross: Math.max(doc.scrollWidth, document.body.scrollWidth) > w + 1,
      parts: { neck: part(sel.neck), tab: part(sel.tab), controls: part(sel.controls) },
      smallText: [...new Set(small)],
    };
  }, selectors);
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
  for (const text of report.smallText) found.push(`small text ${text} (least ${16 * report.scale})`);
  return found;
}
