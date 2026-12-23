import { expect, test, type Page } from "@playwright/test";
import { openApp } from "./support/app";

/**
 * Each page-side harness takes the page over from the app it was opened beside:
 * the app's own copy is stopped, not just moved off the page, so its effects,
 * listeners and timers are not running next to the screen under test.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

interface Harness {
  name: string;
  /** Page-side expression that mounts the harness, resolving when it has. */
  mount: string;
}

const HARNESSES: readonly Harness[] = [
  { name: "design", mount: `import("/test/design/support/mount.tsx").then((m) => m.mountPrimitives(400))` },
  { name: "explore", mount: `import("/test/explore/support/mount.tsx").then((m) => m.mountExplore({}))` },
  { name: "library", mount: `import("/test/library/support/mount.tsx").then((m) => m.showScenario("list"))` },
  { name: "neck", mount: `import("/test/neck/support/mount.tsx").then((m) => m.mountNeck("bend-full@1440"))` },
  { name: "parts", mount: `import("/test/parts/support/mount.tsx").then((m) => m.mountChords())` },
  { name: "play", mount: `import("/test/play/support/mount.tsx").then((m) => m.mountPlay({}))` },
  { name: "practice", mount: `import("/test/practice/support/mount.tsx").then((m) => m.mountScenario("first-visit"))` },
  { name: "shell", mount: `import("/test/shell/support/mount.tsx").then((m) => m.mountShell({}))` },
];

type Marked = Window & { __appRoot?: HTMLElement | null; __first?: Element | null };

/** Opens the app, keeps a handle on its own #root, then runs `expression`; the dev server may reload the page once while it finds dependencies, so retry then. */
async function mountBesideApp(page: Page, expression: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    await openApp(page);
    await page.evaluate(() => {
      (window as Marked).__appRoot = document.getElementById("root");
    });
    try {
      await page.evaluate(expression);
      return;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
    }
  }
}

for (const { name, mount } of HARNESSES) {
  test(`${name}: mounting the harness stops the app's own copy`, async ({ page }) => {
    await mountBesideApp(page, mount);
    const left = await page.evaluate(() => {
      const root = (window as Marked).__appRoot ?? null;
      return {
        hadRoot: root !== null,
        rootChildren: root?.childElementCount ?? -1,
        // The shell is the only thing that carries the main navigation, and a harness shows at most one.
        navigations: document.querySelectorAll("nav[aria-label='Main']").length,
      };
    });
    expect(left.hadRoot, "the app had a #root").toBe(true);
    expect(left.rootChildren, "the app's own root is empty: React cleared it when it unmounted").toBe(0);
    expect(left.navigations, "at most one app shell is in the document").toBeLessThanOrEqual(1);
  });
}

test("design: mounting the primitives twice unmounts the first copy", async ({ page }) => {
  await openApp(page);
  await page.evaluate(`import("/test/design/support/mount.tsx").then((m) => m.mountPrimitives(400))`);
  const drew = await page.evaluate(() => {
    const host = document.querySelector("body > .op");
    (window as Marked).__first = host;
    return host !== null && host.childElementCount > 0;
  });
  expect(drew, "the first mount drew something").toBe(true);
  await page.evaluate(`import("/test/design/support/mount.tsx").then((m) => m.mountPrimitives(500))`);
  const after = await page.evaluate(() => ({
    firstChildren: (window as Marked).__first?.childElementCount ?? -1,
    hosts: document.querySelectorAll("body > .op").length,
  }));
  expect(after.firstChildren, "the first mount's host is empty: its root was unmounted").toBe(0);
  expect(after.hosts, "one panel is on the page").toBe(1);
});
