/**
 * Checks of a laid-out page that more than one spec needs: text cut by a box
 * that hides what overflows it, sideways scrolling, overlapping regions and
 * targets too small to hit.
 */

import type { Page } from "@playwright/test";

/** Waits until nothing slides, unrolls or glides any more (04 section 7): what is measured, or pressed with `force`, before that is not yet in its place. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running" || a.effect?.getComputedTiming().endTime === Infinity));
}

/**
 * Text that a box with `overflow: hidden` (or `clip`) cuts: at the top or the
 * bottom, which loses ascenders and descenders, or at a side without an
 * ellipsis. A box cut with an ellipsis on purpose may run out at its end, and
 * visually hidden text (a box a pixel or two across) is left out. Measured on
 * the font's own height, so a descender that the box shaves is found too.
 */
export async function clippedText(page: Page, scope = "body"): Promise<string[]> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (root === null) return [];
    const found: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = node.textContent?.trim() ?? "";
      const parent = node.parentElement;
      if (text === "" || parent === null || !parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      // Drawings place their own text.
      if (parent.closest("svg") !== null) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
      if (rects.length === 0) continue;
      for (let box: Element | null = parent; box !== null && box !== document.body; box = box.parentElement) {
        const style = getComputedStyle(box);
        const hidesY = style.overflowY === "hidden" || style.overflowY === "clip";
        const hidesX = style.overflowX === "hidden" || style.overflowX === "clip";
        if (!hidesY && !hidesX) continue;
        const outer = box.getBoundingClientRect();
        if (outer.width <= 2 || outer.height <= 2) break;
        const inner = {
          top: outer.top + parseFloat(style.borderTopWidth),
          bottom: outer.bottom - parseFloat(style.borderBottomWidth),
          left: outer.left + parseFloat(style.borderLeftWidth),
          right: outer.right - parseFloat(style.borderRightWidth),
        };
        const ellipsis = style.textOverflow === "ellipsis";
        for (const r of rects) {
          const name = `"${text.slice(0, 30)}" in ${box.tagName.toLowerCase()}.${[...box.classList].join(".")}`;
          if (hidesY && (r.top < inner.top - 0.5 || r.bottom > inner.bottom + 0.5)) found.push(`${name}: cut ${Math.round(Math.max(inner.top - r.top, r.bottom - inner.bottom))} px at the top or bottom`);
          else if (hidesX && !ellipsis && (r.left < inner.left - 0.5 || r.right > inner.right + 0.5)) found.push(`${name}: cut ${Math.round(Math.max(inner.left - r.left, r.right - inner.right))} px at a side`);
        }
      }
    }
    return [...new Set(found)];
  }, scope);
}

/**
 * Text that runs out of the face of its control (a11y-dense-d1 finding 6): a name that does not wrap, in a box that
 * does not grow, spills over its edge onto the next control or is lost under it. Readouts and links are text in the
 * flow and are left out, and so is visually hidden text. Up and down a glyph's box may stand out of a tight line by
 * up to 2 px (its ascent and descent are more than the line height); along it may not.
 */
export async function textOutOfControls(page: Page, scope = ".shell"): Promise<string[]> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector) ?? document.body;
    const found = new Set<string>();
    for (const s of [root, ...document.querySelectorAll("dialog[open]")]) {
      for (const face of s.querySelectorAll("[data-control]")) {
        const kind = face.getAttribute("data-control") ?? "";
        if (kind === "readout" || kind === "link" || face.closest("svg") !== null || !face.checkVisibility({ visibilityProperty: true })) continue;
        const outer = face.getBoundingClientRect();
        if (outer.width <= 2 || outer.height <= 2) continue;
        const walker = document.createTreeWalker(face, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
          const text = node.textContent?.trim() ?? "";
          const parent = node.parentElement;
          if (text === "" || parent === null || !parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) {
            if (r.width <= 1 || r.height <= 1) continue;
            const along = Math.max(outer.left - r.left, r.right - outer.right);
            const across = Math.max(outer.top - r.top, r.bottom - outer.bottom);
            const by = Math.max(along, across);
            if (along > 0.5 || across > 2) found.add(`"${text.slice(0, 30)}" out of ${face.tagName.toLowerCase()}[${kind}] by ${String(Math.round(by))} px`);
          }
        }
      }
    }
    return [...found];
  }, scope);
}

/** How far the page scrolls sideways, in pixels: 0 when it does not. */
export async function sideways(page: Page): Promise<number> {
  return page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
}

/** Pairs of the regions given that overlap by more than a rule, among those drawn: two regions may share the rule between them (4 px at most). */
export async function overlaps(page: Page, selectors: readonly string[]): Promise<string[]> {
  return page.evaluate((list) => {
    const scale = Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1;
    const boxes = list
      .map((s) => ({ s, el: document.querySelector(s) }))
      .filter((b): b is { s: string; el: Element } => b.el !== null && b.el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
      .map(({ s, el }) => ({ s, el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && r.height > 0);
    const found: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]?.r as DOMRect;
        const b = boxes[j]?.r as DOMRect;
        // A region inside another (the lens row in the inspector) is part of it, not over it.
        if (boxes[i]?.el.contains(boxes[j]?.el ?? null) === true || boxes[j]?.el.contains(boxes[i]?.el ?? null) === true) continue;
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 4 * scale && y > 4 * scale) found.push(`${boxes[i]?.s} and ${boxes[j]?.s} by ${Math.round(Math.min(x, y))} px`);
      }
    return found;
  }, selectors);
}

/**
 * Buttons and other targets in `scope` that are drawn smaller than `least` pixels across or down. Without `least`, as
 * small as the density allows (DX-02, 6.1 rule 6): 44 px each way on touch; with a mouse 32 px tall (a list row 28) and
 * 28 px across.
 */
/**
 * The least size of a target at the page's density (6.1 rule 6, DX-02): 44 px
 * each way on touch; with a mouse 32 px tall (28 for a list row) and 28 wide,
 * since a control is as wide as its words and padding. Less half a pixel, for
 * rounding.
 */
export async function leastTarget(page: Page): Promise<{ touch: boolean; across: number; down: number; row: number }> {
  const touch = await page.evaluate(() => {
    const forced = document.documentElement.getAttribute("data-density");
    return forced === "touch" || (forced !== "mouse" && window.matchMedia("(pointer: coarse), (any-pointer: coarse) and (hover: none)").matches);
  });
  return touch ? { touch, across: 43.5, down: 43.5, row: 43.5 } : { touch, across: 27.5, down: 31.5, row: 27.5 };
}

export async function smallTargets(page: Page, scope: string, least?: number): Promise<string[]> {
  return page.evaluate(
    ({ selector, min }) => {
      const root = document.querySelector(selector);
      if (root === null) return [];
      const forced = document.documentElement.getAttribute("data-density");
      const touch = forced === "touch" || (forced !== "mouse" && window.matchMedia("(pointer: coarse), (any-pointer: coarse) and (hover: none)").matches);
      const sizes = (el: Element): [number, number] => (min !== null ? [min, min] : touch ? [44, 44] : [28, el.closest("[data-row]") !== null ? 28 : 32]);
      return [...root.querySelectorAll("button, select, input:not([type=radio]):not([type=checkbox]), [role=button], [role=radio], a[href]")]
        .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.closest("[inert], svg") === null)
        .map((el) => ({ el, r: el.getBoundingClientRect(), least: sizes(el) }))
        .filter(({ r, least: [across, down] }) => r.width > 2 && r.height > 2 && (r.width < across - 0.5 || r.height < down - 0.5))
        .map(({ el, r }) => `${el.getAttribute("aria-label") ?? el.textContent?.trim().slice(0, 24) ?? el.tagName}: ${Math.round(r.width)}x${Math.round(r.height)}`);
    },
    { selector: scope, min: least ?? null },
  );
}
