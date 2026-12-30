import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  color,
  contrastRatio,
  DEFAULT_THEME,
  hardToRead,
  hexOf,
  minTarget,
  multiply,
  readLook,
  rule,
  screenTint,
  setLook,
  spaceUnit,
  themeColors,
  themes,
  themeVars,
  typeScale,
  type Theme,
} from "../../src/design";

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const css = readFileSync(`${SRC}design/overprint.css`, "utf8");
const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Value of a custom property as the stylesheet declares it. */
function cssVar(name: string): string | undefined {
  return new RegExp(`--op-${name}:\\s*([^;]+);`).exec(withoutComments)?.[1]?.trim();
}

const poster: Theme = themes.poster;

describe("tokens", () => {
  it("are the Overprint values of 04 section 4", () => {
    expect(themeColors(poster)).toMatchObject({ paper: "#e5e2da", ink: "#121212", cyan: "#22a7e0", yellow: "#ffd800", finger3: "#e0338a", now: "#ffd800" });
    expect(typeScale).toEqual([13, 15, 18, 24, 36, 56, 96]);
    expect(spaceUnit).toBe(4);
    expect(minTarget).toBe(44);
  });

  it("derive the green from the two inks that make it, and the greys from ink on paper", () => {
    expect(multiply("#22a7e0", "#ffd800")).toBe("#228d00");
    expect(multiply("#ffffff", "#e0338a")).toBe("#e0338a");
    expect(screenTint("#000000", "#ffffff", 0)).toBe("#ffffff");
    expect(screenTint("#000000", "#ffffff", 1)).toBe("#000000");
    expect(themeColors(poster)).toMatchObject({ green: "#228d00", faded: "#565552", quiet: "#c7c5be", hover: "#cecbc4", tint: "#d6d3cc" });
  });

  it("have the type and the sizes in the stylesheet, and the rules in the look", () => {
    // Type and targets grow with the reader's text size; at the default root of 16 px they are the same pixels.
    for (const px of typeScale) expect(cssVar(`type-${px}`), `type ${px}`).toBe(`${px / 16}rem`);
    expect(cssVar("space")).toBe(`${spaceUnit}px`);
    expect(cssVar("target")).toBe("var(--op-control-h)");
    for (const [name, px] of Object.entries(rule)) expect(themeVars(poster)[`--op-rule-${name}`], name).toBe(`${px}px`);
  });
});

describe("the looks", () => {
  const every = Object.entries(themes) as [string, Theme][];

  it.each(every)("%s: every text reads on its background (WCAG AA)", (_, theme) => {
    expect(hardToRead(theme)).toEqual([]);
  });

  it("say what would be hard to read", () => {
    expect(hardToRead({ ...poster, highlight: "#2b2b2b" })).toEqual(["Text on the highlight"]);
  });

  // This is what makes a look one place to change: a color written in a stylesheet or a drawing would stay behind.
  it("are the only place a color is written", () => {
    const files = globSync("**/*.{css,ts,tsx}", { cwd: SRC }).filter((f) => !/^(harness|reference)\//.test(f) && !/^design\/(color|themes?)\.ts$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    const found = files.flatMap((f) => {
      const text = readFileSync(`${SRC}${f}`, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
      return [...text.matchAll(/#[0-9a-f]{6}\b|%23[0-9a-f]{3,6}\b|\b(?:rgba?|hsla?|oklch|oklab)\(|(?:color|background|fill|stroke): (?:#[0-9a-f]{3}\b|white|black)/gi)].map((m) => `${f}: ${m[0]}`);
    });
    expect(found).toEqual([]);
  });

  it("set every property the stylesheets and drawings ask for", () => {
    const text = globSync("**/*.{css,ts,tsx}", { cwd: SRC })
      .map((f) => readFileSync(`${SRC}${f}`, "utf8"))
      .join("\n");
    const set = new Set([...Object.keys(themeVars(poster)), "--op-s", ...[...text.matchAll(/(--op-[a-z0-9-]+)"?:/g)].map((m) => m[1])]);
    const asked = new Set([...text.matchAll(/var\((--op-[a-z0-9-]+)[),]/g)].map((m) => m[1]));
    expect([...asked].filter((name) => !set.has(name))).toEqual([]);
  });

  it("change the colors of the drawings with them", () => {
    expect(hexOf(color.ink)).toBe(themes[DEFAULT_THEME].ink);
    setLook({ id: "night", changes: { ink: "#ffffff" } });
    expect([hexOf(color.ink), hexOf(color.paper)]).toEqual(["#ffffff", themes.night.background]);
    expect(contrastRatio(color.ink, color.paper)).toBeGreaterThan(10);
    setLook({ id: DEFAULT_THEME, changes: {} });
  });

  it("come back from the last visit, without what is not a look", () => {
    const first = { id: DEFAULT_THEME, changes: {}, trying: false };
    expect(readLook(null)).toEqual(first);
    expect(readLook("{")).toEqual(first);
    expect(readLook(JSON.stringify({ id: "toString" }))).toEqual(first);
    const kept = { id: "night", changes: { ink: "#ffffff", bar: "url(x)", corners: "9", lines: 2, other: 1 }, trying: true };
    expect(readLook(JSON.stringify(kept))).toEqual({ id: "night", changes: { ink: "#ffffff", lines: 2 }, trying: true });
    expect(readLook(JSON.stringify({ id: "night" }), "?look=clean").id).toBe("clean");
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

  it("tells the browser if the look is light or dark, for its own controls and scrollbars", () => {
    expect(/\.op\s*\{([^}]*)\}/.exec(withoutComments)?.[1]).toMatch(/color-scheme:\s*var\(--op-scheme\);/);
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

  it("keeps to the direction: no gradients, corners only as round as the look has them, and no shadow but the hard print shadow of a command (UX-01a)", () => {
    expect(withoutComments).not.toMatch(/text-shadow|gradient|letter-spacing/);
    for (const m of withoutComments.matchAll(/radius:\s*([^;]+);/g)) expect(m[1]).toBe("var(--op-corner)");
    const shadows = [...withoutComments.matchAll(/box-shadow:\s*([^;]+);/g)].map((m) => m[1]?.trim());
    expect(shadows.length).toBeGreaterThan(0);
    // An offset print in ink with no blur, a heavy bar drawn inside, or none.
    for (const shadow of shadows) expect(shadow).toMatch(/^(none|var\(--op-print\)|calc\([^)]*\) calc\([^)]*\) 0 var\(--op-ink\)|inset 0 (-?var\(--op-rule-[a-z]+\)|calc\([^)]*\)) 0 var\(--op-ink\))$/);
  });
});
