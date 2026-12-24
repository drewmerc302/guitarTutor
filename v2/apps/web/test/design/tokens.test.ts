import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { color, contrastRatio, font, minimumTextContrast, minTarget, multiply, palette, rule, screenTint, spaceUnit, typeScale, type Hex } from "../../src/design";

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

  it("put a control under the pointer on ink at an 11% screen, where faded text still reads (a11y finding 4); the 14% grey stays the neck's", () => {
    expect(color.hover).toBe(screenTint(color.ink, color.paper, 0.11));
    expect(color.hover).toBe("#cecbc4");
    expect(contrastRatio(color.faded, color.hover)).toBeGreaterThanOrEqual(4.5);
    // The neck's greys never change (04 section 3.2): faded and quiet are what they were.
    expect(color.faded).toBe("#565552");
    expect(color.quiet).toBe("#c7c5be");
  });

  it("are declared with the same values in the stylesheet", () => {
    for (const [name, hex] of Object.entries(color)) expect(cssVar(name), name).toBe(hex);
    // Type and targets grow with the reader's text size; at the default root of 16 px they are the same pixels.
    for (const px of typeScale) expect(cssVar(`type-${px}`), `type ${px}`).toBe(`${px / 16}rem`);
    for (const [name, px] of Object.entries(rule)) expect(cssVar(`rule-${name}`), name).toBe(`${px}px`);
    // Only the music scales (DX-01): the spacing unit is the same pixels on every window, and a target is the control height of the density (DX-02).
    expect(cssVar("space")).toBe(`${spaceUnit}px`);
    expect(cssVar("target")).toBe("var(--op-control-h)");
    expect(cssVar("font-display")).toBe(font.display);
    expect(cssVar("font-text")).toBe(font.text);
  });

  it("keep the smallest touch target at 44 px, the touch control height (6.1 rule 6)", () => {
    expect(minTarget).toBe(44);
  });
});

describe("palette D, amp tolex (DX-03, DX-04)", () => {
  it("has the values of the spec", () => {
    expect(palette).toEqual({
      bar: "#1e1c1a",
      barInk: "#efe4cc",
      barMark: "#d8c49a",
      railBg: "#2e2b28",
      railInk: "#efe4cc",
      railHead: "#d8c49a",
      railFaded: "#bdb3a0",
      railRule: "#d8c49a",
      head: "#8e1c16",
      on: "#121212",
      onInk: "#efe4cc",
      onEdge: "#d8c49a",
      go: "#b3261e",
      goInk: "#ffffff",
    });
  });

  it("is declared with the same values in the stylesheet", () => {
    const kebab = (name: string): string => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
    for (const [name, hex] of Object.entries(palette)) expect(cssVar(kebab(name)), name).toBe(hex);
  });

  it("puts no yellow on a control: Go is the palette's red (DX-04)", () => {
    expect(palette.go).not.toBe(color.yellow);
    expect(Object.values(palette)).not.toContain(color.yellow);
    expect(Object.values(palette)).not.toContain(color.cyan);
  });

  // Every pair of text and ground the palette prints, at its smallest size: all of it meets WCAG AA.
  const pairs: [name: string, text: string, ground: string, px: number][] = [
    ["places and Settings on the bar", "#efe4cc", "#1e1c1a", 14],
    ["text on the rail", "#efe4cc", "#2e2b28", 12],
    ["headers on the rail", "#d8c49a", "#2e2b28", 12],
    ["faded text on the rail", "#bdb3a0", "#2e2b28", 12],
    ["headers on paper", "#8e1c16", "#e5e2da", 12],
    ["faded text on a control under the pointer", "#565552", "#cecbc4", 12],
    ["a chosen choice", "#efe4cc", "#121212", 12],
    ["Go", "#ffffff", "#b3261e", 14],
  ];
  it.each(pairs)("%s passes AA", (_name, text, ground, px) => {
    expect(contrastRatio(text as Hex, ground as Hex)).toBeGreaterThanOrEqual(minimumTextContrast(px));
  });

  it("marks the current place and a chosen choice on the rail with a tan that stands off its ground", () => {
    expect(contrastRatio(palette.barMark, palette.bar)).toBeGreaterThanOrEqual(3);
    expect(contrastRatio(palette.onEdge, palette.railBg)).toBeGreaterThanOrEqual(3);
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

  it("sets no letter-spaced or forced capitals in any stylesheet (04 section 1)", () => {
    const src = fileURLToPath(new URL("../../src/", import.meta.url));
    const sheets = globSync("**/*.css", { cwd: src });
    expect(sheets.length).toBeGreaterThan(5);
    const found = sheets.flatMap((file) => {
      const text = readFileSync(`${src}${file}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      return [...text.matchAll(/(?:letter-spacing|text-transform):(?!\s*(?:inherit|normal|none)\s*;)[^;]+/g)].map((m) => `${file}: ${m[0]}`);
    });
    expect(found).toEqual([]);
  });

  it("keeps to the direction: no gradients or rounded corners, and no shadow but the hard print shadow of a command (UX-01a)", () => {
    expect(withoutComments).not.toMatch(/text-shadow|gradient|border-radius|letter-spacing/);
    const shadows = [...withoutComments.matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1]?.trim());
    expect(shadows.length).toBeGreaterThan(0);
    // An offset print in ink with no blur, a heavy bar drawn inside, or none.
    for (const shadow of shadows) expect(shadow).toMatch(/^(none|var\(--op-print\)|calc\([^)]*\) calc\([^)]*\) 0 var\(--op-ink\)|inset 0 (-?var\(--op-rule-[a-z]+\)|calc\([^)]*\)) 0 var\(--op-ink\))$/);
  });
});
