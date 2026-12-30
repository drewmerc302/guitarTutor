import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * What the a11y gate of the dense shared layer asked of the stylesheets (docs/overnight-gates/a11y-dense-d1.md),
 * read from the rules as written. What only a page shows (text at 200%, the density on a hybrid pointer) is checked
 * in the browser, in e2e/controls.spec.ts.
 */
const sheet = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const overprint = sheet("../../src/design/overprint.css");
const forms = sheet("../../src/design/forms.css");
const shell = sheet("../../src/shell/shell.css");

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

/** The rules of a stylesheet, outside and inside @media, as selectors and declarations. */
function rules(css: string): { selectors: string[]; body: Record<string, string> }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .map((m) => ({
      selectors: (m[1] ?? "").split(/,(?![^(]*\))/).map(norm),
      body: Object.fromEntries([...(m[2] ?? "").matchAll(/([a-z-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1] ?? "", norm(d[2] ?? "")])),
    }))
    .filter((r) => !r.selectors.some((s) => s.startsWith("@")));
}

/** The declarations every rule that names `selector` gives it, the later ones winning. */
function declared(css: string, selector: string): Record<string, string> {
  return Object.assign({}, ...rules(css).filter((r) => r.selectors.includes(norm(selector))).map((r) => r.body)) as Record<string, string>;
}

describe("the focus ring on the rail (finding 1)", () => {
  const faces = [
    ".op .op-rail .op-row:focus-visible",
    ".op .op-rail .op-pick:focus-visible",
    ".op .op-rail .op-choice-option input:focus-visible + span",
    ".op .op-rail .op-toggle input:focus-visible + .op-toggle-face",
  ];
  it("is drawn inside a row or a chip, in ink, so it lands on the control's own paper and never on its neighbor", () => {
    for (const face of faces) {
      const d = declared(overprint, face);
      expect(d["outline-color"], face).toBe("var(--op-ink)");
      expect(d["outline-offset"], face).toBe("calc(-1 * var(--op-rule-plain))");
    }
  });

  it("is cream on a chosen one, which is ink", () => {
    for (const face of [
      '.op .op-rail .op-row[aria-checked="true"]:focus-visible',
      '.op .op-rail .op-row[aria-pressed="true"]:focus-visible',
      '.op .op-rail .op-pick[aria-pressed="true"]:focus-visible',
      ".op .op-rail .op-choice-option input:checked:focus-visible + span",
      ".op .op-rail .op-toggle input:checked:focus-visible + .op-toggle-face",
    ])
      expect(declared(overprint, face)["outline-color"], face).toBe("var(--op-on-ink)");
  });

  it("turns the edge of a chip or an option cream, the second tone, which reads on the rail", () => {
    for (const face of [".op .op-rail .op-pick:focus-visible", ".op .op-rail .op-choice-option:has(input:focus-visible)", ".op .op-rail .op-toggle:has(input:focus-visible)"])
      expect(declared(overprint, face)["border-color"], face).toBe("var(--op-rail-ink)");
  });
});

describe("text sizes (findings 2 and 3)", () => {
  it("sets a readout's caption at the chrome's text size, which grows on touch (DX-02)", () => {
    expect(declared(overprint, ".op .op-readout-caption")["font-size"]).toBe("var(--op-text)");
  });

  it("sets headers and legends at 14 px with no synthesized small capitals: Zilla Slab has none, and letter-spaced capitals are banned (04 section 3)", () => {
    expect(overprint).toMatch(/--op-header-font: 700 0\.875rem /);
    for (const [css, selector] of [
      [overprint, ".op .op-header"],
      [overprint, ".op .op-choice legend"],
      [overprint, ".op .op-stepper-label"],
      [forms, ".op .op-field > label"],
      [shell, ".shell .shell-strings legend"],
    ] as const) {
      const d = declared(css, selector);
      expect(d.font, selector).toBe("var(--op-header-font)");
      expect(d["font-variant-caps"], selector).toBeUndefined();
      expect(d["text-transform"], selector).toBeUndefined();
    }
  });
});

describe("a control under the pointer (finding 4)", () => {
  it("takes the hover grey, on which faded text reads, never the neck's quiet grey", () => {
    for (const css of [overprint, forms]) {
      for (const rule of rules(css).filter((r) => r.selectors.some((s) => s.includes(":hover")))) {
        if (rule.body.background !== undefined) expect(rule.body.background, rule.selectors.join(", ")).not.toBe("var(--op-quiet)");
      }
    }
    expect(declared(overprint, ".op .op-button:hover").background).toBe("var(--op-hover)");
    expect(declared(overprint, ".op .op-row:hover").background).toBe("var(--op-hover)");
  });
});

describe("the top bar (finding 7)", () => {
  it("draws a place's focus ring clear of the 3 px bar under the current place", () => {
    expect(declared(shell, ".shell .shell-nav a").border).toBeUndefined();
    expect(declared(shell, ".shell .shell-nav a")["border-bottom"]).toBe("var(--op-rule-plain) solid transparent");
    expect(declared(shell, ".shell .shell-nav a:focus-visible")["outline-offset"]).toBe("calc(-1 * var(--op-rule-plain) - 1px)");
  });
});

describe("one choice of a list (finding 8)", () => {
  it("fills the checked radio row with ink and shows its check, as a pressed one", () => {
    expect(declared(overprint, '.op .op-row[aria-checked="true"]').background).toBe("var(--op-on)");
    expect(declared(overprint, '.op .op-row[aria-checked="true"] .op-tick').display).toBe("block");
  });
});

describe("chosen on the rail (finding 9)", () => {
  it("has a tan edge of 2 px, which never renders as 1", () => {
    for (const face of [".op .op-rail .op-choice-option:has(input:checked)", ".op .op-rail .op-toggle:has(input:checked)", '.op .op-rail .op-pick[aria-pressed="true"]']) {
      const d = declared(overprint, face);
      expect(d["border-color"], face).toBe("var(--op-on-edge)");
      expect(d["border-width"], face).toBe("var(--op-rule-fine)");
    }
  });
});
