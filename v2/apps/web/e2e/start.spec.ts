import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/**
 * The start page and its three doors (UX-05a), the demo piece, the empty screens (UX-06a), reopening as it was left
 * (UX-07b), the phone strip that names the open piece (UX-12m) and the Library row that says where you stopped (UX-10a).
 * Each test starts a new browser profile, so that the first visit is a first visit.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;

/** The page at its bare address, once the session has read what the last visit left. */
async function firstVisit(page: Page): Promise<void> {
  // The short window's notice (CX-08) is answered, so that a test of a short window sees the screen alone.
  await page.addInitScript(() => localStorage.getItem("guitar-tutor-subject-short-notice") ?? localStorage.setItem("guitar-tutor-subject-short-notice", "done"));
  await page.goto("/");
  await withSession(page, (s) => s.ready);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Nothing sounds: the player is paused, the drill is not running, and the browser's own audio context was not started. */
async function expectSilence(page: Page): Promise<void> {
  const quiet = await withSession(page, (s) => ({ play: s.play.getState().transport?.playing ?? false, practice: s.practice.getState().playing, sound: s.shell.getState().sound }));
  expect(quiet).toEqual({ play: false, practice: null, sound: "ready" });
}

/** The browser's storage holds this many items. The Library shows a deletion at once and writes it a moment later, so a test that reloads waits for this first. */
async function expectStored(page: Page, count: number): Promise<void> {
  const stored = (): Promise<number> =>
    page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const open = indexedDB.open("guitar-tutor");
          open.onerror = () => reject(open.error ?? new Error("the database could not be opened"));
          open.onsuccess = () => {
            const items = open.result.transaction("items").objectStore("items").count();
            items.onsuccess = () => {
              open.result.close();
              resolve(items.result);
            };
          };
        }),
    );
  await expect.poll(stored).toBe(count);
}

const door = (page: Page, name: RegExp) => page.locator(".start-door").filter({ hasText: name });

test.describe("a first visit", () => {
  test("a bare address opens the start page: the bar with no place marked, a headline, a sentence, two doors, the line about sound and a link", async ({ page }) => {
    await firstVisit(page);
    await expect(page).toHaveTitle("Guitar Tutor");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pick up the guitar");
    await expect(page.locator(".start-door")).toHaveCount(2);
    await expect(page.locator(".start-door .start-door-title")).toHaveText(["Practice a scale or chord", "Play along with a song"]);
    await expect(page.getByText("Nothing makes a sound until you press something.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Already have a tab of a song? Add it here" })).toHaveAttribute("href", "#/library");
    await expect(page.locator('.shell-top nav [aria-current="page"]')).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Guitar Tutor" })).toHaveAttribute("href", "#/practice");
    await expectSilence(page);
    await expect(page.locator(".shell")).toHaveScreenshot("start-1180x820.png", SNAPSHOT);
  });

  for (const [width, height] of [
    [1000, 700],
    [600, 844],
  ] as const) {
    test(`the page does not break at 200% text, at ${String(width)} wide: two doors, no scrolling sideways`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await firstVisit(page);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      const across = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      expect(across).toBe(true);
      await expect(page.locator(".start-door")).toHaveCount(2);
      const outside = await page.evaluate(() => [...document.querySelectorAll(".start-door")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5).length);
      expect(outside).toBe(0);
    });
  }

  test("the demo piece is in the Library, marked Demo", async ({ page }) => {
    await firstVisit(page);
    await page.getByRole("link", { name: "Songs", exact: true }).click();
    const row = page.locator(".lib-row", { hasText: "Amazing Grace" });
    await expect(row).toHaveCount(1);
    await expect(row.locator(".lib-type")).toHaveText("Demo");
  });
});

test.describe("the doors", () => {
  test("Practice a scale or chord opens Practice on a scale at 80 bpm, ready to start, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Practice a scale/).click();
    await expect(page).toHaveURL(/#\/practice\/scales$/);
    await expect(page.getByRole("heading", { level: 2 }).first()).toContainText("A minor pentatonic, box 1");
    await expect(page.getByRole("button", { name: /^Start A minor pentatonic, box 1/ })).toBeVisible();
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(80);
    await expectSilence(page);
  });

  test("Play along with a tab opens the demo in Play, paused at bar 1, at full speed, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await expect(page).toHaveURL(/#\/play$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Amazing Grace");
    const transport = await withSession(page, (s) => s.play.getState().transport);
    expect(transport).toMatchObject({ bar: 1, speed: 1, loop: null, playing: false });
    await expectSilence(page);
  });

  test("with the demo piece deleted, Play along with a song lands on the page of songs", async ({ page }) => {
    await firstVisit(page);
    await withSession(page, (s) => s.library.commands.deleteItem(s.library.getState().demo.id));
    await page.goto("/#/start");
    await expect(door(page, /Play along/)).toContainText("Add a file of your own");
    await door(page, /Play along/).click();
    await expect(page).toHaveURL(/#\/library$/);
    // The song to strum that comes with the app is still there.
    await expect(page.locator(".lib-row")).toHaveCount(1);
  });
});

test.describe("a bare address and a link to a screen", () => {
  test("a link to a screen opens that screen, never the start page first, also on a first visit", async ({ page }) => {
    await page.goto("/#/library");
    await withSession(page, (s) => s.ready);
    await expect(page.getByRole("heading", { level: 1, name: "Songs" })).toBeVisible();
    await expect(page.locator(".start")).toHaveCount(0);
    await page.goto("/#/practice/scales");
    await expect(page.locator(".start")).toHaveCount(0);
  });

  test("after a screen has been shown, a bare address reopens it, and the wordmark goes to the page all practice starts from", async ({ page }) => {
    await page.goto("/#/practice/scales");
    await withSession(page, (s) => s.ready);
    await page.goto("/");
    await expect(page).toHaveURL(/#\/practice\/scales$/);
    await expect(page.locator(".start")).toHaveCount(0);
    await page.getByRole("link", { name: "Guitar Tutor" }).click();
    await expect(page).toHaveURL(/#\/practice$/);
    await expect(page.locator(".hub-card")).toHaveCount(8);
    await page.goBack();
    await expect(page).toHaveURL(/#\/practice\/scales$/);
  });

  test("going back from a reopened screen does not come to the bare address again", async ({ page }) => {
    await page.goto("/#/practice/scales");
    await withSession(page, (s) => s.ready);
    await page.goto("/");
    await expect(page).toHaveURL(/#\/practice\/scales$/);
    await page.goto("about:blank");
    await page.goBack();
    await expect(page).toHaveURL(/#\/practice\/scales$/);
  });
});

test.describe("the demo piece can be deleted, and stays deleted", () => {
  test("deleted from the Library it is not added again at the next visit, and Settings brings it back", async ({ page }) => {
    await firstVisit(page);
    await page.goto("/#/library");
    const row = page.locator(".lib-row", { hasText: "Amazing Grace" });
    await row.getByRole("button", { name: /^More/ }).click();
    await row.getByRole("button", { name: /^Delete/ }).click();
    await expect(page.locator(".lib-row", { hasText: "Amazing Grace" })).toHaveCount(0);
    await expectStored(page, 1);
    await page.reload();
    await withSession(page, (s) => s.ready);
    await expect(page.locator(".lib-row")).toHaveCount(1);
    await page.getByRole("button", { name: "Settings" }).click();
    const bring = page.getByRole("dialog").getByRole("button", { name: "Bring back the demo songs" });
    await bring.click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".lib-row", { hasText: "Amazing Grace" })).toHaveCount(1);
    await page.reload();
    await withSession(page, (s) => s.ready);
    await expect(page.locator(".lib-row", { hasText: "Amazing Grace" })).toHaveCount(1);
  });

  test("Settings says where you left off is kept on this device only", async ({ page }) => {
    await firstVisit(page);
    await page.getByRole("button", { name: "Settings" }).click();
    await expect(page.getByRole("dialog")).toContainText("Where you left off is kept on this device only.");
  });
});

test.describe("the empty screens", () => {
  test("Practice's History with no sessions", async ({ page }) => {
    await openApp(page, { hash: "#/practice/scales" });
    await page.locator('[data-part="more"]').click();
    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByText("Nothing to fill in: start any drill and it is logged by itself.")).toBeVisible();
    await expect(page.locator('[data-part="example"]')).toContainText("Example of an entry in the history");
    await page.getByRole("button", { name: "Start a drill" }).click();
    await expect(page.getByRole("button", { name: /^Start A minor/ })).toBeVisible();
  });

  test("Saved views with none, and a search with no matches", async ({ page }) => {
    await openApp(page, { demo: true });
    await withSession(page, async (s) => {
      s.practice.commands.changeDrill("strumming");
      s.practice.commands.save("A progression");
    });
    await page.goto("/#/saved");
    await page.getByRole("tab", { name: "Saved views" }).click();
    await expect(page.getByText("No saved views yet. An interval you save in Practice appears here.")).toBeVisible();
    await expect(page.locator('[data-part="example"]')).toContainText("Example of a saved view");
    await page.goto("/#/library");
    await page.getByRole("searchbox").fill("amzing grce");
    await expect(page.getByText("Nothing matches \u201camzing grce\u201d.")).toBeVisible();
    await page.getByRole("button", { name: "Amazing Grace" }).click();
    await expect(page.locator(".lib-row", { hasText: "Amazing Grace" })).toHaveCount(1);
    await page.getByRole("searchbox").fill("zzzz");
    await page.getByRole("button", { name: "Clear the search" }).click();
    await expect(page.getByRole("searchbox")).toHaveValue("");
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
    await withSession(page, async (s) => {
      for (const { id } of s.library.getState().rows) await s.library.commands.deleteItem(id);
    });
    await page.goto("/#/library");
    await page.getByRole("button", { name: "Bring back the demo songs" }).waitFor();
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

  test("a door's name is its title; where it goes is its description", async ({ page }) => {
    await firstVisit(page);
    await expect(page.getByRole("button", { name: "Practice a scale or chord", exact: true })).toHaveAccessibleDescription("Opens Practice. A minor pentatonic, box 1, on the neck, at 80 bpm, ready to start.");
  });

  test("a long title on a phone on its side can be read whole on Play, by a press on the title there", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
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
  /** The heading is under the bar, with nothing over it: the element at its top corner is the heading itself. On Practice it is the name of the drill, for the page's own is only read out. */
  async function expectWhole(page: Page, where: string, level: 1 | 2 = 1): Promise<void> {
    const h1 = page.getByRole("heading", { level }).first();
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
    [844, 390],
  ] as const) {
    for (const answer of ["Start over", "Got it"] as const) {
      test(`${answer} at ${String(width)} by ${String(height)}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await firstVisit(page);
        // A page that opens on what was set up in it; Scales opens on the same in every session, and says nothing.
        await page.goto("/#/practice/arpeggios");
        await withSession(page, (s) => s.practice.commands.setTempo(104));
        await page.goto("/");
        await expect(page.locator(".shell-restored")).toBeVisible();
        await page.locator(".shell-restored").getByRole("button", { name: answer }).click();
        await expect(page.locator(".shell-restored")).toHaveCount(0);
        await expectWhole(page, `Practice, ${answer}`, 2);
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
    await withSession(page, async (s) => {
      for (const { id } of s.library.getState().rows) await s.library.commands.deleteItem(id);
    });
    await page.goto("/#/library");
    await page.goto("about:blank");
    await page.goto("/#/play");
    await withSession(page, (s) => s.ready);
    await expect(page).toHaveURL(/#\/library$/);
    await expect(page.getByText("No songs yet.")).toBeVisible();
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
    await expect(line).toContainText("Back where you left off: Amazing Grace, bar 9, at 75% speed, looping bars 9 to 11.");
    expect(await withSession(page, (s) => s.play.getState().transport)).toMatchObject({ bar: 9, speed: 0.75, playing: false, loop: { fromBar: 9, toBar: 11 } });
    await expectSilence(page);
    await line.getByRole("button", { name: "Start over" }).click();
    await expect(line).toHaveCount(0);
    expect(await withSession(page, (s) => s.play.getState().transport)).toMatchObject({ bar: 1, speed: 1, playing: false, loop: null });
    await expect(page.getByRole("main")).toBeFocused();
  });

  test("Practice: the drill and its tempo come back, and nothing sounds", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Practice a scale/).click();
    await withSession(page, (s) => s.practice.commands.setTempo(104));
    await page.goto("/");
    await expect(page).toHaveURL(/#\/practice\/scales$/);
    // Scales opens the same way in every session: there is nothing to say of where it was left.
    await expect(page.locator(".explore-title")).toHaveText("A minor pentatonic, box 1 (E shape)");
    await expect(page.locator(".shell-restored")).toHaveCount(0);
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(104);
    await expectSilence(page);
  });

  test("Practice: the root, the type and the position come back, and the line goes with the next screen", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Practice a scale/).click();
    await withSession(page, (s) => {
      s.explore.commands.setLens({ type: "chord", quality: "m7" });
      s.explore.commands.setRoot({ letter: "D", accidental: 0 });
    });
    const title = await withSession(page, (s) => s.explore.getState().title);
    await page.goto("/");
    await expect(page).toHaveURL(/#\/practice\/chords$/);
    await expect(page.locator(".shell-restored")).toContainText(`Back where you left off: ${title}, at 80 bpm.`);
    await page.getByRole("link", { name: "Songs", exact: true }).click();
    await expect(page.locator(".shell-restored")).toHaveCount(0);
  });

  test("the line fits at 844 by 390 and at 640 by 360", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => s.play.commands.seekBar(9));
    for (const [width, height] of [
      [844, 390],
      [640, 360],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      await expect(page.locator(".shell-restored")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    }
  });
});

test.describe("the Library row says where you stopped", () => {
  test("the piece last open in Play shows the bar it stopped at, after what it is and when it was played", async ({ page }) => {
    await firstVisit(page);
    await door(page, /Play along/).click();
    await withSession(page, (s) => s.play.commands.seekBar(9));
    await page.getByRole("link", { name: "Songs", exact: true }).click();
    const row = page.locator(".lib-row", { hasText: "Amazing Grace" });
    await expect(row.locator(".lib-line-under")).toContainText("stopped at bar 9");
  });
});
