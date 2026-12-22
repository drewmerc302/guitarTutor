import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The start page and its three doors (UX-05a), the demo piece, the empty screens (UX-06a), reopening as it was left
 * (UX-07b), the phone strip that names the open piece (UX-12m) and the Library row that says where you stopped (UX-10a).
 * Each test starts a new browser profile, so that the first visit is a first visit.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const PICTURES = "/private/tmp/claude-501/s/313627428786/scratchpad/ux4/after";

/** The page at its bare address, once the session has read what the last visit left. */
async function firstVisit(page: Page): Promise<void> {
  await page.goto("/");
  await withSession(page, (s) => s.ready);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Nothing sounds: the player is paused, the drill is not running, and the browser's own audio context was not started. */
async function expectSilence(page: Page): Promise<void> {
  const quiet = await withSession(page, (s) => ({ play: s.play.getState().transport?.playing ?? false, practice: s.practice.getState().playing, sound: s.shell.getState().sound }));
  expect(quiet).toEqual({ play: false, practice: null, sound: "ready" });
}

const door = (page: Page, name: RegExp) => page.locator(".start-door").filter({ hasText: name });

test.describe("a first visit", () => {
  test("a bare address opens the start page: the bar with no place marked, a headline, a sentence, three doors, the line about sound and a link", async ({ page }) => {
    await firstVisit(page);
    await expect(page).toHaveTitle("Guitar Tutor");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pick up the guitar");
    await expect(page.locator(".start-door")).toHaveCount(3);
    await expect(page.locator(".start-door .start-door-title")).toHaveText(["Learn a scale or chord", "Practice with a click", "Play along with a tab"]);
    await expect(page.getByText("Nothing makes a sound until you press something.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Already have a file? Add it in the Library" })).toHaveAttribute("href", "#/library");
    await expect(page.locator('.shell-top nav [aria-current="page"]')).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Guitar Tutor" })).toHaveAttribute("href", "#/start");
    await expectSilence(page);
    await expect(page.locator(".shell")).toHaveScreenshot("start-1180x820.png", SNAPSHOT);
    await page.screenshot({ path: `${PICTURES}/start-1180x820.png` });
  });

  for (const [width, height] of [
    [390, 844],
    [320, 640],
  ] as const) {
    test(`the three doors stack and all fit on the first screen at ${String(width)} by ${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await firstVisit(page);
      const fits = await page.evaluate(() => {
        const doors = [...document.querySelectorAll<HTMLElement>(".start-door")].map((el) => el.getBoundingClientRect());
        const bottom = document.querySelector<HTMLElement>(".shell-bottom")?.getBoundingClientRect().top ?? window.innerHeight;
        const link = document.querySelector<HTMLElement>(".start-file")?.getBoundingClientRect();
        return {
          stacked: doors.every((r, i) => i === 0 || r.top >= (doors[i - 1]?.bottom ?? 0) - 1),
          sameLeft: new Set(doors.map((r) => Math.round(r.left))).size === 1,
          doorsBottom: Math.max(...doors.map((r) => r.bottom)),
          lowest: Math.max(...doors.map((r) => r.bottom), link?.bottom ?? 0),
          bottom,
          across: document.documentElement.scrollWidth <= window.innerWidth,
        };
      });
      expect(fits.stacked).toBe(true);
      expect(fits.sameLeft).toBe(true);
      // All three doors are on the first screen at both sizes; the link under them may be below the fold at 320 by 640.
      expect(fits.doorsBottom).toBeLessThanOrEqual(fits.bottom);
      if (height >= 800) expect(fits.lowest).toBeLessThanOrEqual(fits.bottom);
      expect(fits.across).toBe(true);
      await page.screenshot({ path: `${PICTURES}/start-${String(width)}x${String(height)}.png` });
      if (width === 390) await expect(page.locator(".shell")).toHaveScreenshot("start-390x844.png", SNAPSHOT);
    });
  }

  test("the page does not break at 200% text", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await firstVisit(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    const across = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(across).toBe(true);
    await expect(page.locator(".start-door")).toHaveCount(3);
  });

  test("the demo piece is in the Library, marked Demo", async ({ page }) => {
    await firstVisit(page);
    await page.getByRole("link", { name: "Library", exact: true }).click();
    const row = page.locator(".lib-row", { hasText: "Minor blues in B" });
    await expect(row).toHaveCount(1);
    await expect(row.locator(".lib-demo")).toHaveText("Demo");
    await page.screenshot({ path: `${PICTURES}/library-with-demo-1180x820.png` });
  });
});

test.describe("the doors", () => {
  test("Learn a scale or chord opens Explore on A minor pentatonic, box 1, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Learn a scale/).click();
    await expect(page).toHaveURL(/#\/explore$/);
    const title = await withSession(page, (s) => s.explore.getState().title);
    expect(title).toMatch(/A minor pentatonic/);
    expect(await withSession(page, (s) => s.explore.getState().position.index)).toBe(1);
    await expectSilence(page);
  });

  test("Practice with a click opens Practice on the same scale at 80 bpm, ready to start, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Practice with a click/).click();
    await expect(page).toHaveURL(/#\/practice$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("A minor pentatonic, box 1");
    await expect(page.getByRole("button", { name: /^Start A minor pentatonic, box 1/ })).toBeVisible();
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(80);
    await expectSilence(page);
  });

  test("Play along with a tab opens the demo in Play, paused at bar 1, at full speed, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await expect(page).toHaveURL(/#\/play$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Minor blues in B");
    const transport = await withSession(page, (s) => s.play.getState().transport);
    expect(transport).toMatchObject({ bar: 1, speed: 1, loop: null, playing: false });
    await expectSilence(page);
  });

  test("with the demo piece deleted, Play along with a tab lands on Play's empty state", async ({ page }) => {
    await firstVisit(page);
    await withSession(page, (s) => s.library.commands.deleteItem(s.library.getState().demo.id));
    await page.goto("/#/start");
    await expect(door(page, /Play along/)).toContainText("Add a file of your own");
    await door(page, /Play along/).click();
    await expect(page).toHaveURL(/#\/play$/);
    await expect(page.getByText("A tab scrolls past while the neck shows where your fingers go.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Bring back the demo piece" })).toBeVisible();
    await page.screenshot({ path: `${PICTURES}/play-empty-1180x820.png` });
  });
});

test.describe("a bare address and a link to a screen", () => {
  test("a link to a screen opens that screen, never the start page first, also on a first visit", async ({ page }) => {
    await page.goto("/#/library");
    await withSession(page, (s) => s.ready);
    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    await expect(page.locator(".start")).toHaveCount(0);
    await page.goto("/#/practice");
    await expect(page.locator(".start")).toHaveCount(0);
  });

  test("after a screen has been shown, a bare address reopens it, and the wordmark still goes to the start page", async ({ page }) => {
    await page.goto("/#/practice");
    await withSession(page, (s) => s.ready);
    await page.goto("/");
    await expect(page).toHaveURL(/#\/practice$/);
    await expect(page.locator(".start")).toHaveCount(0);
    await page.getByRole("link", { name: "Guitar Tutor" }).click();
    await expect(page).toHaveURL(/#\/start$/);
    await expect(page.locator(".start-door")).toHaveCount(3);
    await expect(page.locator('.shell-top nav [aria-current="page"]')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/#\/practice$/);
  });

  test("going back from a reopened screen does not come to the bare address again", async ({ page }) => {
    await page.goto("/#/explore");
    await withSession(page, (s) => s.ready);
    await page.goto("/");
    await expect(page).toHaveURL(/#\/explore$/);
    await page.goto("about:blank");
    await page.goBack();
    await expect(page).toHaveURL(/#\/explore$/);
  });
});

test.describe("the demo piece can be deleted, and stays deleted", () => {
  test("deleted from the Library it is not added again at the next visit, and Settings brings it back", async ({ page }) => {
    await firstVisit(page);
    await page.goto("/#/library");
    const row = page.locator(".lib-row", { hasText: "Minor blues in B" });
    await row.getByRole("button", { name: /^More/ }).click();
    await row.getByRole("button", { name: /^Delete/ }).click();
    await expect(page.locator(".lib-row", { hasText: "Minor blues in B" })).toHaveCount(0);
    await page.screenshot({ path: `${PICTURES}/library-empty-1180x820.png` });
    await page.reload();
    await withSession(page, (s) => s.ready);
    await expect(page.locator(".lib-row")).toHaveCount(0);
    await expect(page.getByText("Songs, progressions, exercises and saved views live here.")).toBeVisible();
    await page.getByRole("button", { name: "Settings" }).click();
    const bring = page.getByRole("dialog").getByRole("button", { name: "Bring back the demo piece" });
    await bring.click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".lib-row", { hasText: "Minor blues in B" })).toHaveCount(1);
    await page.reload();
    await withSession(page, (s) => s.ready);
    await expect(page.locator(".lib-row", { hasText: "Minor blues in B" })).toHaveCount(1);
  });

  test("Settings says where you left off is kept on this device only", async ({ page }) => {
    await firstVisit(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("dialog")).toContainText("Where you left off is kept on this device only.");
  });
});

test.describe("the empty screens", () => {
  test("Play with only the demo piece offers it as the one yellow button, with an example of a tab", async ({ page }) => {
    await firstVisit(page);
    await page.goto("/#/play");
    await expect(page.getByRole("button", { name: "Try the demo blues" })).toBeVisible();
    await expect(page.locator(".op-go")).toHaveCount(1);
    await expect(page.locator('[data-part="example"]')).toHaveAttribute("aria-hidden", "true");
    const inert = await page.locator('[data-part="example"]').evaluate((el) => (el as HTMLElement).inert);
    expect(inert).toBe(true);
    await page.screenshot({ path: `${PICTURES}/play-nothing-open-1180x820.png` });
    await page.getByRole("button", { name: "Try the demo blues" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Minor blues in B");
  });

  test("Practice's History with no sessions", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByText("Nothing to fill in: start any drill and it is logged by itself.")).toBeVisible();
    await expect(page.locator('[data-part="example"]')).toContainText("Example of an entry in the history");
    await page.screenshot({ path: `${PICTURES}/history-empty-1180x820.png` });
    await page.getByRole("button", { name: "Start a drill" }).click();
    await expect(page.getByRole("button", { name: /^Start A minor/ })).toBeVisible();
  });

  test("Saved views with none, and a search with no matches", async ({ page }) => {
    await openApp(page, { demo: true });
    await page.getByRole("tab", { name: "Saved views" }).click();
    await expect(page.getByText("Save a view from Explore and it appears here.")).toBeVisible();
    await expect(page.locator('[data-part="example"]')).toContainText("Example of a saved view");
    await page.screenshot({ path: `${PICTURES}/saved-views-empty-1180x820.png` });
    await page.getByRole("tab", { name: "All" }).click();
    await page.getByRole("searchbox").fill("mnor blus");
    await expect(page.getByText("Nothing matches \u201cmnor blus\u201d.")).toBeVisible();
    await page.getByRole("button", { name: "Minor blues in B" }).click();
    await expect(page.locator(".lib-row", { hasText: "Minor blues in B" })).toHaveCount(1);
    await page.getByRole("searchbox").fill("zzzz");
    await page.getByRole("button", { name: "Clear the search" }).click();
    await expect(page.getByRole("searchbox")).toHaveValue("");
    await page.screenshot({ path: `${PICTURES}/library-search-1180x820.png` });
  });
});

test.describe("what a screen reader is told (a11y review of step 4)", () => {
  test("the restore line is not announced in Stage, where it is not shown", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => s.play.commands.seekBar(9));
    await page.goto("/");
    await expect(page.locator(".shell-restored")).toBeVisible();
    await withSession(page, (s) => s.play.commands.toggleStage());
    await expect(page.locator(".shell-restored")).toHaveCount(0);
    await page.waitForTimeout(900);
    expect(await page.locator('[role="status"]').allTextContents()).not.toContainEqual(expect.stringContaining("Back where you left off"));
  });

  test("the example pictures read at 4.5 to 1 or better", async ({ page }) => {
    await firstVisit(page);
    await page.goto("/#/play");
    await page.getByRole("button", { name: "Try the demo blues" }).waitFor();
    const ratio = await page.locator('[data-part="example"]').evaluate((el) => {
      const channels = (c: string): number[] => (c.match(/[\d.]+/g) ?? []).map(Number);
      const lum = ([r, g, b]: number[]): number => {
        const f = (v: number): number => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
        return 0.2126 * f(r ?? 0) + 0.7152 * f(g ?? 0) + 0.0722 * f(b ?? 0);
      };
      let opacity = 1;
      for (let n: Element | null = el; n !== null; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      const fg = channels(getComputedStyle(el).color);
      let paper: Element | null = el;
      while (paper !== null && channels(getComputedStyle(paper).backgroundColor).length > 3 && channels(getComputedStyle(paper).backgroundColor)[3] === 0) paper = paper.parentElement;
      const bg = channels(getComputedStyle(paper ?? document.body).backgroundColor);
      const mixed = [0, 1, 2].map((i) => (fg[i] ?? 0) * opacity + (bg[i] ?? 0) * (1 - opacity));
      const [hi, lo] = [Math.max(lum(mixed), lum(bg)), Math.min(lum(mixed), lum(bg))];
      return (hi + 0.05) / (lo + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

  test("the wordmark is the current place on the start page, and nowhere else", async ({ page }) => {
    await firstVisit(page);
    await expect(page.getByRole("link", { name: "Guitar Tutor" })).toHaveAttribute("aria-current", "page");
    await page.goto("/#/library");
    await expect(page.getByRole("link", { name: "Guitar Tutor" })).not.toHaveAttribute("aria-current", "page");
  });

  test("a door's name is its title; where it goes is its description", async ({ page }) => {
    await firstVisit(page);
    await expect(page.getByRole("button", { name: "Learn a scale or chord", exact: true })).toHaveAccessibleDescription("Opens Explore. A minor pentatonic, box 1, on the neck.");
  });

  test("a long title on the phone can be read whole on Play, by a press on the title there", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await firstVisit(page);
    await door(page, /Play along/).click();
    const long = "A very long title for a piece of music that goes on and on and on and on and on, part two";
    await withSession(page, (s, t) => s.library.commands.renameItem(s.library.getState().demo.id, t), long);
    const title = page.locator(".play-title-button");
    await expect(title).toBeVisible();
    await title.click();
    await expect(title).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".play-title-full")).toBeVisible();
    await expect(page.locator(".play-title-full")).toHaveText(long);
  });
});

test.describe("the heading is whole after the restore line is answered, and on a direct load", () => {
  /** The heading is under the bar, with nothing over it: the element at its top corner is the heading itself. */
  async function expectWhole(page: Page, where: string): Promise<void> {
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1, where).toBeVisible();
    const shape = await h1.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const bar = document.querySelector(".shell-top")?.getBoundingClientRect().bottom ?? 0;
      const hit = document.elementFromPoint(r.left + 4, r.top + 3);
      const main = document.querySelector("main");
      return { top: r.top, bar, covered: hit === null || !(el === hit || el.contains(hit)), ring: main === null ? "" : getComputedStyle(main).outlineStyle };
    });
    expect(shape.top, where).toBeGreaterThanOrEqual(shape.bar);
    expect(shape.covered, `${where}: nothing over its top edge`).toBe(false);
    expect(shape.ring, `${where}: no ring drawn over it after a press`).toBe("none");
  }

  for (const [width, height] of [
    [1180, 820],
    [390, 844],
  ] as const) {
    for (const answer of ["Start over", "Got it"] as const) {
      test(`${answer} at ${String(width)} by ${String(height)}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await firstVisit(page);
        await door(page, /Practice with a click/).click();
        await withSession(page, (s) => s.practice.commands.setTempo(104));
        await page.goto("/");
        await expect(page.locator(".shell-restored")).toBeVisible();
        await page.locator(".shell-restored").getByRole("button", { name: answer }).click();
        await expect(page.locator(".shell-restored")).toHaveCount(0);
        await expectWhole(page, `Practice, ${answer}`);
      });
    }
  }

  test("Play after Start over at 1180 by 820, and Play with nothing open on a direct load", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => s.play.commands.seekBar(9));
    await page.goto("/");
    await page.locator(".shell-restored").getByRole("button", { name: "Start over" }).click();
    await expectWhole(page, "Play, Start over");
    await withSession(page, (s) => s.library.commands.deleteItem(s.library.getState().demo.id));
    await page.goto("/#/library");
    await page.goto("about:blank");
    await page.goto("/#/play");
    await withSession(page, (s) => s.ready);
    await expect(page.getByText("A tab scrolls past while the neck shows where your fingers go.")).toBeVisible();
    await expectWhole(page, "Play, nothing open");
  });
});

test.describe("reopening as it was left", () => {
  test("Play: the song, the bar, the speed and the loop come back paused, with one line and a way to start over", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => {
      s.play.commands.setSpeed(0.75);
      s.play.commands.setLoopBars(9, 11);
      s.play.commands.seekBar(9);
    });
    await page.evaluate(() => void localStorage.getItem("guitar-tutor-place"));
    await page.goto("/");
    await expect(page).toHaveURL(/#\/play$/);
    const line = page.locator(".shell-restored");
    await expect(line).toContainText("Back where you left off: Minor blues in B, bar 9, at 75% speed, looping bars 9 to 11.");
    expect(await withSession(page, (s) => s.play.getState().transport)).toMatchObject({ bar: 9, speed: 0.75, playing: false, loop: { fromBar: 9, toBar: 11 } });
    await expectSilence(page);
    await page.screenshot({ path: `${PICTURES}/restored-play-1180x820.png` });
    await line.getByRole("button", { name: "Start over" }).click();
    await expect(line).toHaveCount(0);
    expect(await withSession(page, (s) => s.play.getState().transport)).toMatchObject({ bar: 1, speed: 1, playing: false, loop: null });
    await expect(page.getByRole("main")).toBeFocused();
  });

  test("Practice: the drill and its tempo come back, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Practice with a click/).click();
    await withSession(page, (s) => s.practice.commands.setTempo(104));
    await page.goto("/");
    await expect(page).toHaveURL(/#\/practice$/);
    await expect(page.locator(".shell-restored")).toContainText("Back where you left off: A minor pentatonic, box 1, at 104 bpm.");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(104);
    await expectSilence(page);
    await page.locator(".shell-restored").getByRole("button", { name: "Got it" }).click();
    await expect(page.locator(".shell-restored")).toHaveCount(0);
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(104);
  });

  test("Explore: the root, the type and the position come back, and the line goes with the next screen", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Learn a scale/).click();
    await withSession(page, (s) => {
      s.explore.commands.setLens({ type: "chord", quality: "m7" });
      s.explore.commands.setRoot({ letter: "D", accidental: 0 });
    });
    const title = await withSession(page, (s) => s.explore.getState().title);
    await page.goto("/");
    await expect(page).toHaveURL(/#\/explore$/);
    await expect(page.locator(".shell-restored")).toContainText(`Back where you left off: ${title}.`);
    await page.getByRole("link", { name: "Practice", exact: true }).click();
    await expect(page.locator(".shell-restored")).toHaveCount(0);
  });

  test("the line fits at 390 by 844 and at 320 by 640", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => s.play.commands.seekBar(9));
    for (const [width, height] of [
      [390, 844],
      [320, 640],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.locator(".shell-restored")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${PICTURES}/restored-play-${String(width)}x${String(height)}.png` });
    }
  });
});

test.describe("the phone strip names the open piece", () => {
  const LONG = "A very long title for a piece of music that goes on and on and on and on and on, part two";

  for (const [width, height] of [
    [390, 844],
    [320, 640],
  ] as const) {
    test(`at ${String(width)} by ${String(height)}, with a long title, and at 200% text`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await firstVisit(page);
      await door(page, /Play along/).click();
      const strip = page.locator(".shell-title");
      await expect(strip).toHaveText("Minor blues in B");
      await withSession(page, (s) => s.library.commands.renameItem(s.library.getState().demo.id, "A very long title for a piece of music that goes on and on and on and on and on, part two"));
      await expect(strip).toHaveText(LONG);
      for (const text of ["100%", "200%"] as const) {
        if (text === "200%") await page.addStyleTag({ content: "html { font-size: 200%; }" });
        const shape = await page.evaluate(() => {
          const top = document.querySelector<HTMLElement>(".shell-top");
          const title = document.querySelector<HTMLElement>(".shell-title");
          const settings = top?.querySelector<HTMLElement>("button");
          const t = title?.getBoundingClientRect();
          const s = settings?.getBoundingClientRect();
          return {
            height: top?.getBoundingClientRect().height ?? 0,
            across: document.documentElement.scrollWidth <= window.innerWidth,
            beside: t !== undefined && s !== undefined && t.right <= s.left + 1,
            ellipsis: title === null ? "" : getComputedStyle(title).textOverflow,
            name: title?.textContent ?? "",
          };
        });
        expect(shape.height, text).toBe(60);
        expect(shape.across, text).toBe(true);
        expect(shape.beside, text).toBe(true);
        expect(shape.ellipsis, text).toBe("ellipsis");
        expect(shape.name, text).toBe(LONG);
      }
      await page.screenshot({ path: `${PICTURES}/strip-title-${String(width)}x${String(height)}.png` });
    });
  }

  test("with nothing open it still says Play, and on the other screens the name of the screen", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openApp(page, { hash: "#/play" });
    await expect(page.locator(".shell-title")).toHaveText("Play");
    await page.goto("/#/explore");
    await expect(page.locator(".shell-title")).toHaveText("Explore");
  });
});

test.describe("the Library row says where you stopped", () => {
  test("the piece last open in Play shows the bar it stopped at, after what it is and when it was played", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => s.play.commands.seekBar(9));
    await page.getByRole("link", { name: "Library", exact: true }).click();
    const row = page.locator(".lib-row", { hasText: "Minor blues in B" });
    await expect(row.locator(".lib-line-under")).toContainText("stopped at bar 9");
    await page.screenshot({ path: `${PICTURES}/library-stopped-1180x820.png` });
  });
});
