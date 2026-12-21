import { expect, test } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * How the placeholder screens and shell look. Each picture goes, with its
 * line here, when the real screen takes over.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;

test("Library with a song", async ({ page }) => {
  await openApp(page, { fixtures: ["blues-12bar-bm"] });
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page).toHaveScreenshot("library.png", SNAPSHOT);
});
