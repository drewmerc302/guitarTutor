import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { currentDensity, DENSITY, DENSITY_ATTRIBUTE, densityOf, TOUCH_QUERY } from "../../src/design";

/**
 * Density follows the pointer (04 section 3.2, DX-02): one set of chrome sizes for a mouse or a trackpad, one for touch,
 * on the root as custom properties. A test, or the player, can force either with `data-density` on the root, which wins
 * over the media query.
 */
const css = readFileSync(fileURLToPath(new URL("../../src/design/scale.css", import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the first rule whose selector matches `selector`, as a map of custom properties. */
function block(selector: RegExp): Record<string, string> {
  const at = css.search(selector);
  if (at < 0) return {};
  const open = css.indexOf("{", at);
  const close = css.indexOf("}", open);
  const body = css.slice(open + 1, close);
  return Object.fromEntries([...body.matchAll(/(--op-[a-z-]+):\s*([^;]+);/g)].map((m) => [m[1] ?? "", (m[2] ?? "").trim()]));
}

/** What each density's values are as the stylesheet must declare them: in rem, so that the reader's own text size still counts. */
function expected(density: "mouse" | "touch"): Record<string, string> {
  const d = DENSITY[density];
  const rem = (px: number): string => `${String(px / 16)}rem`;
  return {
    "--op-control-h": rem(d.control),
    "--op-row-h": rem(d.row),
    "--op-text": rem(d.text),
    "--op-command-text": rem(d.command),
    "--op-pad": rem(d.pad),
    "--op-gap": rem(d.gap),
    "--op-top-h": rem(d.top),
    "--op-rail-w": rem(d.rail),
    "--op-chip": rem(d.chip),
    "--op-large-h": rem(d.large),
  };
}

describe("the density tokens (DX-02)", () => {
  it("have the sizes of the spec, in pixels at a 16 px root", () => {
    expect(DENSITY.mouse).toEqual({ control: 32, row: 28, text: 14, command: 16, pad: 9, gap: 6, top: 44, rail: 236, chip: 30, large: 32 });
    expect(DENSITY.touch).toEqual({ control: 44, row: 44, text: 16, command: 18, pad: 12, gap: 8, top: 52, rail: 272, chip: 44, large: 56 });
  });

  it("are on the root for a mouse, the default", () => {
    const root = block(/(^|\n)\s*:root\s*\{/);
    for (const [name, value] of Object.entries(expected("mouse"))) expect(root[name], name).toBe(value);
  });

  it("are the touch sizes for a coarse pointer, or a touch screen with no hover beside a trackpad (a11y finding 5), unless the root says mouse", () => {
    expect(TOUCH_QUERY).toBe("(pointer: coarse), (any-pointer: coarse) and (hover: none)");
    expect(css).toMatch(/@media\s*\(pointer:\s*coarse\),\s*\(any-pointer:\s*coarse\)\s*and\s*\(hover:\s*none\)\s*\{\s*:root:not\(\[data-density="mouse"\]\)\s*\{/);
    const coarse = block(/:root:not\(\[data-density="mouse"\]\)/);
    for (const [name, value] of Object.entries(expected("touch"))) expect(coarse[name], name).toBe(value);
  });

  it("can be forced: data-density on the root wins over the media query, both ways", () => {
    expect(DENSITY_ATTRIBUTE).toBe("data-density");
    const touch = block(/:root\[data-density="touch"\]\s*\{/);
    for (const [name, value] of Object.entries(expected("touch"))) expect(touch[name], name).toBe(value);
    const mouse = block(/:root\[data-density="mouse"\]\s*\{/);
    for (const [name, value] of Object.entries(expected("mouse"))) expect(mouse[name], name).toBe(value);
  });
});

/** A document whose media queries answer `matches`, with `override` in data-density on the root. */
function page(matches: (query: string) => boolean, override: string | null = null): Document {
  return {
    documentElement: { getAttribute: (name: string) => (name === DENSITY_ATTRIBUTE ? override : null) },
    defaultView: { matchMedia: (query: string) => ({ matches: matches(query) }) },
  } as unknown as Document;
}

describe("currentDensity", () => {
  it("asks the media query of the stylesheet: an iPad with a trackpad, whose touch screen has no hover, is touch", () => {
    expect(currentDensity(page((q) => q === TOUCH_QUERY))).toBe("touch");
    expect(currentDensity(page(() => false))).toBe("mouse");
    expect(currentDensity(page((q) => q === TOUCH_QUERY, "mouse"))).toBe("mouse");
  });
});

describe("densityOf", () => {
  it("follows the pointer when nothing forces it", () => {
    expect(densityOf(null, false)).toBe("mouse");
    expect(densityOf(null, true)).toBe("touch");
  });

  it("takes the override on the root over the pointer, and ignores a value it does not know", () => {
    expect(densityOf("touch", false)).toBe("touch");
    expect(densityOf("mouse", true)).toBe("mouse");
    expect(densityOf("large", true)).toBe("touch");
    expect(densityOf("", false)).toBe("mouse");
  });
});
