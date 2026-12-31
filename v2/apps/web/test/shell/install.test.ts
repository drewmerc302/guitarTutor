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

describe("what the page says before its scripts run", () => {
  const content = (name: string): string => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(html)?.[1] ?? "";

  it("has a title, a description and a picture for link previews and search engines, and words where scripts are off", () => {
    expect(/<title>([^<]*)<\/title>/.exec(html)?.[1]).toBe(content("og:title"));
    expect(content("description")).toBe(content("og:description"));
    // A longer one is cut off in a list of results.
    expect(content("description").length).toBeGreaterThan(50);
    expect(content("description").length).toBeLessThanOrEqual(155);
    expect(html).toMatch(/<noscript>[\s\S]*Guitar Pro[\s\S]*<\/noscript>/);
    // A preview takes a whole address only, and the size it is told.
    const image = new URL(content("og:image"));
    expect(image.origin).toBe(new URL(content("og:url")).origin);
    const png = readFileSync(web(`public${image.pathname}`));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)].map(String)).toEqual([content("og:image:width"), content("og:image:height")]);
  });
});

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
