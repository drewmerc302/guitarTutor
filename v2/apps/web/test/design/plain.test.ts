import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * What the look leaves out, in every stylesheet and screen of the app: soft shadows, shading, rounded cards, motion that
 * is neither the music nor an answer to a press, and emoji. What is let through is named here with its reason.
 */
const src = fileURLToPath(new URL("../../src/", import.meta.url));
const files = readdirSync(src, { recursive: true, encoding: "utf8" });
const read = (path: string): string => readFileSync(src + path, "utf8").replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
// The engine's own gallery is not the app's look.
const sheets = files.filter((f) => f.endsWith(".css") && !/^(reference|harness|app)\//.test(f)).sort();

/** Every declaration of `property` in a sheet, as "sheet: value". */
const declared = (css: string, property: string): string[] =>
  [...css.matchAll(new RegExp(`(?:^|[;{\\s])${property}\\s*:\\s*([^;}]+)`, "g"))].map((m) => (m[1] ?? "").replace(/\s+/g, " ").trim());

/** A shadow with a blur: its third length is not 0. */
const isSoft = (value: string): boolean => {
  if (value === "none" || value === "var(--op-print)") return false;
  const lengths = value.replace(/\b(?:calc|var)\((?:[^()]|\([^()]*\))*\)/g, "x").split(" ").filter((part) => part !== "inset");
  return lengths[2] !== "0";
};

const all = (find: (css: string) => string[]): string[] => sheets.flatMap((f) => find(read(f)).map((v) => `${f}: ${v}`));

describe("the plain look", () => {
  it("has no soft shadows: a shadow is a hard print in one ink", () => {
    expect(all((css) => declared(css, "box-shadow").filter(isSoft))).toEqual([]);
    expect(all((css) => declared(css, "text-shadow").filter((v) => v !== "none"))).toEqual([]);
    // The paper halo that keeps the focus ring of the circle readable on ink.
    const halo = "screens/practice/practice.css: drop-shadow(0 0 1.5px var(--op-paper)";
    expect(all((css) => css.match(/drop-shadow\([^)]*\)/g) ?? [])).toEqual([halo, halo]);
    expect(isSoft("0 4px 12px rgba(0, 0, 0, 0.3)")).toBe(true);
    expect(isSoft("2px 2px 0 var(--op-bar-ink)")).toBe(false);
  });

  it("shades nothing: the gradients are the two triangles of a list's arrow, hard stripes and the fade at the ends of the tab", () => {
    const found = all((css) => css.match(/[a-z-]*gradient\(/g) ?? []);
    expect(found).toEqual(["design/forms.css: linear-gradient(", "design/forms.css: linear-gradient(", "parts/parts.css: linear-gradient(", "screens/library/library.css: repeating-linear-gradient("]);
  });

  it("moves only for the music or an answer: a sheet that opens, the dim behind it, and the stripe of a file being read", () => {
    expect(all((css) => [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((m) => m[1] ?? ""))).toEqual([
      "parts/parts.css: op-sheet-in",
      "parts/parts.css: op-dim-in",
      "screens/library/library.css: lib-slide",
      // The arm of the metronome and its light, with the click.
      "screens/practice/practice.css: practice-arm-light",
      "screens/practice/practice.css: practice-arm-right",
      "screens/practice/practice.css: practice-arm-jump",
      // A chord that was just added to a progression.
      "screens/practice/practice.css: practice-added",
      // The chord up next, in the last beats before it.
      "screens/practice/practice.css: practice-flash",
      // The picture of a chord sheet that rolls up, beside the one of a song, and its chord of now.
      "screens/practice/practice.css: sheet-roll",
      "screens/practice/practice.css: sheet-now",
      // The picture of a song playing along, over the drills: what the app is for, as it looks while the music goes.
      "screens/practice/practice.css: song-roll",
      "screens/practice/practice.css: song-first",
      "screens/practice/practice.css: song-bend",
      "screens/practice/practice.css: song-slide",
      "screens/practice/practice.css: song-near",
      "screens/practice/practice.css: song-far",
      "screens/practice/practice.css: song-word",
    ]);
    const lifts = all((css) => [...css.matchAll(/([^{}]*:hover[^{}]*)\{([^{}]*)\}/g)].filter((m) => /\b(transform|translate|scale)\s*:/.test(m[2] ?? "")).map((m) => (m[1] ?? "").trim()));
    expect(lifts).toEqual([]);
  });

  it("has no emoji", () => {
    // Text symbols such as the check and the arrows are drawn in ink; what is meant is what a system draws in color.
    const found = files.filter((f) => /\.(tsx?|css)$/.test(f)).filter((f) => /\p{Emoji_Presentation}/u.test(readFileSync(src + f, "utf8")));
    expect(found).toEqual([]);
  });
});
