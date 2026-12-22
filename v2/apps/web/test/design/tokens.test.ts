import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { color, font, minTarget, multiply, rule, screenTint, spaceUnit, typeScale } from "../../src/design";

const css = readFileSync(fileURLToPath(new URL("../../src/design/overprint.css", import.meta.url)), "utf8");
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Value of a custom property as the stylesheet declares it. */
function cssVar(name: string): string | undefined {
  return new RegExp(`--op-${name}:\\s*([^;]+);`).exec(withoutComments)?.[1]?.trim();
}

describe("tokens", () => {
  it("are the Overprint values of 04 section 4", () => {
    expect(color.paper).toBe("#e5e2da");
    expect(color.ink).toBe("#121212");
    expect(color.cyan).toBe("#22a7e0");
    expect(color.yellow).toBe("#ffd800");
    expect(color.magenta).toBe("#e0338a");
    expect(typeScale).toEqual([13, 15, 18, 24, 36, 56, 96]);
    expect(spaceUnit).toBe(4);
    expect(minTarget).toBe(44);
  });

  it("derive the green from the two inks that make it, and the greys from ink on paper", () => {
    expect(multiply("#22a7e0", "#ffd800")).toBe("#228d00");
    expect(color.green).toBe(multiply(color.cyan, color.yellow));
    expect(multiply("#ffffff", "#e0338a")).toBe("#e0338a");
    expect(multiply("#000000", "#e0338a")).toBe("#000000");
    expect(screenTint("#000000", "#ffffff", 0)).toBe("#ffffff");
    expect(screenTint("#000000", "#ffffff", 1)).toBe("#000000");
    // The two greys lie between ink and paper, the faded one nearer the ink.
    const level = (hex: string): number => parseInt(hex.slice(1, 3), 16);
    expect(level(color.faded)).toBeGreaterThan(level(color.ink));
    expect(level(color.quiet)).toBeGreaterThan(level(color.faded));
    expect(level(color.paper)).toBeGreaterThan(level(color.quiet));
  });

  it("tint a field: ink at a 7% screen, between the paper and the hover grey (UX-01a)", () => {
    expect(color.tint).toBe(screenTint(color.ink, color.paper, 0.07));
    expect(color.tint).toBe("#d6d3cc");
  });

  it("are declared with the same values in the stylesheet", () => {
    for (const [name, hex] of Object.entries(color)) expect(cssVar(name), name).toBe(hex);
    // Type and targets grow with the reader's text size; at the default root of 16 px they are the same pixels.
    for (const px of typeScale) expect(cssVar(`type-${px}`), `type ${px}`).toBe(`${px / 16}rem`);
    for (const [name, px] of Object.entries(rule)) expect(cssVar(`rule-${name}`), name).toBe(`${px}px`);
    // The spacing unit follows the UI scale S (CX-09); at S = 1 it is the same pixels.
    expect(cssVar("space")).toBe(`calc(${spaceUnit}px * var(--op-s, 1))`);
    expect(cssVar("target")).toBe(`${minTarget / 16}rem`);
    expect(cssVar("font-display")).toBe(font.display);
    expect(cssVar("font-text")).toBe(font.text);
  });
});

describe("the stylesheet", () => {
  it("styles nothing outside its own root class", () => {
    const rules = withoutComments
      .replace(/@font-face\s*\{[^}]*\}/g, "")
      .match(/[^{}]+(?=\{)/g)
      ?.map((s) => s.trim())
      .filter((s) => !s.startsWith("@"));
    expect(rules?.length ?? 0).toBeGreaterThan(5);
    for (const selector of rules ?? []) {
      for (const part of selector.split(/,(?![^(]*\))/)) expect(part.trim(), selector).toMatch(/^\.op\b/);
    }
  });

  it("is light only, and says so to the browser's own controls and scrollbars", () => {
    expect(/\.op\s*\{([^}]*)\}/.exec(withoutComments)?.[1]).toMatch(/color-scheme:\s*light;/);
  });

  it("loads fonts from the installed packages only", () => {
    const urls = [...withoutComments.matchAll(/url\(([^)]*)\)/g)].map((m) => (m[1] ?? "").replace(/["']/g, ""));
    expect(urls.length).toBeGreaterThanOrEqual(3);
    for (const u of urls) {
      expect(u).toMatch(/^@fontsource(-variable)?\/.+-latin-.+\.woff2$/);
      expect(u, "latin only").not.toMatch(/latin-ext|vietnamese/);
    }
    expect(withoutComments).not.toMatch(/@import|https?:/);
  });

  it("keeps to the direction: no gradients or rounded corners, and no shadow but the hard print shadow of a command (UX-01a)", () => {
    expect(withoutComments).not.toMatch(/text-shadow|gradient|border-radius|letter-spacing/);
    const shadows = [...withoutComments.matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1]?.trim());
    expect(shadows.length).toBeGreaterThan(0);
    // An offset print in ink with no blur, a heavy bar drawn inside, or none.
    for (const shadow of shadows) expect(shadow).toMatch(/^(none|var\(--op-print\)|calc\([^)]*\) calc\([^)]*\) 0 var\(--op-ink\)|inset 0 (-?var\(--op-rule-[a-z]+\)|calc\([^)]*\)) 0 var\(--op-ink\))$/);
  });
});
