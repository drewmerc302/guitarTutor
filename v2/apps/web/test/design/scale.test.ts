import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { applyScale, currentScale, uiScale } from "../../src/design";

describe("the UI scale S (CX-09)", () => {
  it("is the smaller of width / 1200 and height / 830, between 1 and 1.8, rounded down to 0.01", () => {
    const cases: [number, number, number][] = [
      [1000, 510, 1],
      [744, 1000, 1],
      [1194, 690, 1],
      [1470, 830, 1],
      [1920, 1460, 1.6],
      [2560, 1440, 1.73],
      [3840, 1460, 1.75],
      [3840, 3000, 1.8],
      [1300, 900, 1.08],
      [1250, 2000, 1.04],
    ];
    for (const [w, h, s] of cases) expect([w, h, uiScale(w, h)]).toEqual([w, h, s]);
  });

  it("is 1 at 1470 x 830 and below, and never above 1.8", () => {
    expect(uiScale(1200, 830)).toBe(1);
    expect(uiScale(320, 200)).toBe(1);
    expect(uiScale(10000, 10000)).toBe(1.8);
  });
});

describe("only the music scales (DX-01)", () => {
  const sheet = (name: string): string => readFileSync(fileURLToPath(new URL(`../../src/design/${name}`, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

  it("leaves the root's font size to the reader: no stylesheet of the kit sizes it by S", () => {
    for (const name of ["scale.css", "overprint.css", "forms.css"]) {
      const css = sheet(name);
      expect(css, name).not.toMatch(/font-size:[^;]*--op-s/);
      expect(/(^|\n)\s*html\s*\{[^}]*font-size/.test(css), name).toBe(false);
    }
  });

  it("keeps the chrome's spacing unit and targets off S", () => {
    for (const name of ["overprint.css", "forms.css"]) expect(sheet(name), name).not.toMatch(/--op-s\b/);
  });

  it("still puts S on the root for the music", () => {
    const set: Record<string, string> = {};
    const root = { style: { setProperty: (k: string, v: string) => void (set[k] = v) } } as unknown as HTMLElement;
    applyScale(1.6, root);
    expect(set["--op-s"]).toBe("1.6");
    expect(currentScale()).toBe(1.6);
    applyScale(1, root);
    expect(currentScale()).toBe(1);
  });
});
