import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, themes } from "../../src/design";
import { installWay } from "../../src/shell/install";

const web = (path: string): string => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const html = readFileSync(web("index.html"), "utf8");

interface Manifest {
  name: string;
  short_name: string;
  display: string;
  start_url: string;
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}

describe("the Home Screen install (CX-06)", () => {
  const manifest = JSON.parse(readFileSync(web("public/manifest.webmanifest"), "utf8")) as Manifest;

  it("has a web app manifest that opens the app standalone, in the app's own colors", () => {
    expect(manifest.name).toBe("Guitar Tutor");
    expect(manifest.short_name.length).toBeGreaterThan(0);
    expect(manifest.display).toBe("standalone");
    // No page of its own: the app opens where the last visit ended.
    expect(manifest.start_url).toBe("./");
    expect(manifest.theme_color, "the bar charcoal (DX-03)").toBe(themes[DEFAULT_THEME].bar);
    expect(manifest.background_color).toBe(themes[DEFAULT_THEME].background);
  });

  it("has icons at 180, 192 and 512 pixels, and the files are there", () => {
    const sizes = manifest.icons.map((i) => i.sizes);
    for (const size of ["180x180", "192x192", "512x512"]) {
      expect(sizes).toContain(size);
    }
    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      expect(existsSync(web(`public/${icon.src.replace(/^\.?\//, "")}`)), icon.src).toBe(true);
    }
  });

  it("is offered in a browser on an iPad or where the browser can ask, and never in the app itself", () => {
    expect(installWay(false, false, false)).toBe("steps");
    expect(installWay(undefined, false, true)).toBe("ask");
    expect(installWay(undefined, false, false)).toBeNull();
    expect(installWay(true, false, false)).toBeNull();
    expect(installWay(undefined, true, true)).toBeNull();
  });

  it("is linked from the page with the Apple tags, and asks for no service worker", () => {
    expect(html).toMatch(/<link[^>]+rel="manifest"[^>]+href="[^"]*manifest\.webmanifest"/);
    expect(html).toMatch(/<meta[^>]+name="apple-mobile-web-app-capable"[^>]+content="yes"/);
    expect(html).toMatch(/<meta[^>]+name="apple-mobile-web-app-status-bar-style"/);
    expect(html).toMatch(/<meta[^>]+name="apple-mobile-web-app-title"/);
    expect(html).toMatch(/<link[^>]+rel="apple-touch-icon"[^>]+href="[^"]*"/);
    expect(html).toMatch(/<meta[^>]+name="theme-color"[^>]+content="#ffffff"/);
    expect(html).not.toMatch(/serviceWorker/);
  });
});
