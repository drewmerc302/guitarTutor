import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { CHORDS, BASS, LONG_TITLE } from "../test/play/support/pieces";

/**
 * The Play screen in a real browser, at the stand size, on the real session:
 * the pieces are imported through the worker and played on the audio clock.
 * States that are hard to reach (a file whose timing cannot be trusted, sound
 * that failed) go through a fake session on top of the app's own.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const BLUES = "blues-12bar-bm";

/** Imports a piece that is not a fixture. */
async function add(page: Page, piece: { name: string; text: string }): Promise<string> {
  return withSession(
    page,
    async (session, file) => {
      const { commands } = session.library;
      const read = await commands.importFile(new File([file.text], `${file.name}.atex`));
      if (!read.ok) throw new Error(read.message);
      const added = await commands.acceptImport();
      if (!added.ok || added.id === undefined) throw new Error("no id");
      return added.id;
    },
    piece,
  );
}

/** Opens a library item in the player and waits for the screen. */
async function show(page: Page, id: string, { tap = true }: { tap?: boolean } = {}): Promise<void> {
  expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
  await withSession(page, (s) => s.shell.commands.dismissToast());
  // A key press is the first gesture of the page: the browser unlocks sound with it, and the screen stops saying that sound waits.
  if (tap) await page.keyboard.press("Shift");
  await expect(page.locator(".play")).toBeVisible();
}

async function openFixture(page: Page, name = BLUES, options: { tap?: boolean } = {}): Promise<string> {
  const [id = ""] = await openApp(page, { fixtures: [name] });
  await show(page, id, options);
  return id;
}

const play = (page: Page): ReturnType<Page["locator"]> => page.locator(".play");
const transport = (page: Page) => withSession(page, (s) => s.play.getState().transport);
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

test("the main state: a piece with chords, paused, with every region of 5.2", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, CHORDS));
  await withSession(page, (s) => s.play.commands.setColorBy("finger"));
  await withSession(page, (s) => s.play.commands.seekBar(6));
  await expect(page.getByRole("heading", { level: 1, name: "Twelve bars with chords" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stage" })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Position" })).toBeVisible();
  await expect(page.locator("svg[data-neck]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(play(page)).toHaveScreenshot("main.png", SNAPSHOT);
});

test("the neck is at least 45% of the window's height, and the transport buttons are 56 px", async ({ page }) => {
  await openFixture(page);
  const neck = await box(page, "svg[data-neck]");
  expect(neck.height / 820).toBeGreaterThanOrEqual(0.45);
  for (const name of ["Play", "Back to start"]) {
    const b = (await page.getByRole("button", { name, exact: true }).boundingBox()) ?? { height: 0, width: 0 };
    expect(b.height, name).toBeGreaterThanOrEqual(56);
  }
  // Every control a hand has to hit is at least 44 px each way.
  const small = await page.locator(".play button, .play [role=slider], .play input[type=radio]").evaluateAll((els) =>
    els
      .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent ?? "", box: el.parentElement?.matches(".op-choice-option") ? el.parentElement.getBoundingClientRect() : el.getBoundingClientRect() }))
      .filter((c) => c.box.width > 0 && (c.box.width < 43.5 || c.box.height < 43.5))
      .map((c) => `${c.name}: ${Math.round(c.box.width)}x${Math.round(c.box.height)}`),
  );
  expect(small).toEqual([]);
});

test("play and pause, back to start, speed and the bar stepper work on the real player", async ({ page }) => {
  await openFixture(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => (await transport(page))?.playing).toBe(true);
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await transport(page))?.playing).toBe(false);

  await page.getByRole("button", { name: "Decrease speed" }).click();
  expect((await transport(page))?.speed).toBeCloseTo(0.95, 2);
  await expect(page.locator("output", { hasText: "95%" })).toBeVisible();

  await page.getByRole("button", { name: "Increase bar" }).click();
  await expect.poll(async () => (await transport(page))?.bar).toBe(2);
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect.poll(async () => (await transport(page))?.bar).toBe(1);

  await page.getByRole("radio", { name: "1 bar" }).check();
  expect((await transport(page))?.countIn).toBe(1);
});

test("L loops the bar and F enters and leaves Stage; the buttons do the same", async ({ page }) => {
  await openFixture(page);
  await page.keyboard.press("l");
  await expect.poll(async () => (await transport(page))?.loop?.fromBar).toBe(1);
  await expect(page.getByRole("button", { name: "Clear loop" })).toBeVisible();
  await page.getByRole("button", { name: "Clear loop" }).click();
  expect((await transport(page))?.loop).toBeNull();
  await page.getByRole("button", { name: "Loop this bar" }).click();
  expect((await transport(page))?.loop?.fromBar).toBe(1);

  await page.keyboard.press("f");
  await expect(page.locator(".play[data-stage]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave Stage" })).toBeVisible();
  await page.keyboard.press("f");
  await expect(page.locator(".play[data-stage]")).toHaveCount(0);
  await page.getByRole("button", { name: "Stage", exact: true }).click();
  await expect(page.locator(".play[data-stage]")).toBeVisible();
  await page.getByRole("button", { name: "Leave Stage" }).click();
  await expect(page.locator(".play[data-stage]")).toHaveCount(0);
});

test("a loop cleared with a handle focused gives the focus to the loop button", async ({ page }) => {
  await openFixture(page);
  await page.keyboard.press("l");
  const handle = page.getByRole("slider", { name: "Loop start" });
  await handle.focus();
  await withSession(page, (s) => s.play.commands.clearLoop());
  await expect(page.getByRole("button", { name: "Loop this bar" })).toBeFocused();
});

test("tapping the ribbon seeks, and dragging along it makes a loop", async ({ page }) => {
  await openFixture(page);
  const ribbon = await box(page, ".op-ribbon");
  await page.mouse.click(ribbon.x + ribbon.width * 0.8, ribbon.y + 100);
  await expect.poll(async () => (await transport(page))?.bar).toBeGreaterThan(1);
  await page.keyboard.press("Home");
  await withSession(page, (s) => s.play.commands.seekBar(1));
  await page.mouse.move(ribbon.x + ribbon.width * 0.3, ribbon.y + 100);
  await page.mouse.down();
  await page.mouse.move(ribbon.x + ribbon.width * 0.6, ribbon.y + 100, { steps: 6 });
  await page.mouse.move(ribbon.x + ribbon.width * 0.9, ribbon.y + 100, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await transport(page))?.loop).not.toBeNull();
});

test("the neck options are out of the way until asked for, and show what the session has", async ({ page }) => {
  await openFixture(page);
  await expect(page.getByRole("radio", { name: "Along the string" })).toHaveCount(0);
  await page.getByRole("button", { name: "Neck options" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("radio", { name: "Across the strings" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Next notes" })).toBeChecked();
  await dialog.getByRole("group", { name: "Colour by" }).getByRole("radio", { name: "Finger" }).check();
  expect(await withSession(page, (s) => s.play.getState().neck.colorBy)).toBe("finger");
  await dialog.getByRole("radio", { name: "Whole neck" }).check();
  expect(await withSession(page, (s) => s.play.getState().neck.camera)).toBe("full");
  await dialog.getByRole("radio", { name: "Along the string" }).check();
  expect(await withSession(page, (s) => s.play.getState().neck.depiction)).toBe("along");
  await dialog.getByRole("radio", { name: "Off" }).first().check();
  expect(await withSession(page, (s) => s.play.getState().neck.lookahead)).toBe("off");
  await dialog.getByRole("radio", { name: "Note name" }).check();
  expect(await withSession(page, (s) => s.shell.getState().settings.labels)).toBe("note");
  await expect(dialog).toHaveScreenshot("neck-options.png", SNAPSHOT);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a bend: the gauge shows the step, and with reduced motion it fills while the marker stays", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.seekToTick(480));
  const gauge = page.locator('[data-part="bend-gauge"]');
  await expect(gauge).toBeVisible();
  await expect(gauge).toContainText(/full/i);
  const fill = (await gauge.locator('[data-part="bend-fill"]').evaluate((el) => Number(el.getAttribute("data-fill")))) ?? 0;
  expect(fill).toBeGreaterThan(0);
  expect(fill).toBeLessThanOrEqual(1);
  const staying = await page.locator('svg[data-neck] [data-marker][data-kind="active"]').count();
  expect(staying).toBeGreaterThan(0);
  await expect(play(page)).toHaveScreenshot("bend-reduced-motion.png", SNAPSHOT);
});

test("with nothing loaded the screen says so and goes to the Library", async ({ page }) => {
  await openApp(page, { hash: "#/play" });
  await expect(page.getByText("Nothing is open")).toBeVisible();
  await expect(play(page)).toHaveScreenshot("empty.png", SNAPSHOT);
  await page.getByRole("button", { name: "Open the Library" }).click();
  await expect(page).toHaveURL(/#\/library$/);
});

test("sound that is still locked is said once, and the picture runs", async ({ page }) => {
  // The test driver's own scripts count as gestures, so the browser's flag is stood in for: a page nobody has touched yet.
  await page.addInitScript(() => Object.defineProperty(navigator, "userActivation", { value: { hasBeenActive: false, isActive: false } }));
  await openFixture(page, BLUES, { tap: false });
  await expect(page.getByText("Sound starts when you tap or press a key")).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByText("Sound starts when you tap or press a key")).toHaveCount(0);
});

test.describe("states that go through the fake session", () => {
  async function mount(page: Page, options: Record<string, unknown>): Promise<void> {
    await openFixture(page);
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay(${JSON.stringify(options)}))`);
    await expect(page.locator(".play")).toBeVisible();
  }

  test("sound failed keeps the picture and the transport", async ({ page }) => {
    await mount(page, { sound: "failed" });
    await expect(page.getByText(/Sound could not start/)).toBeVisible();
    await expect(page.locator("svg[data-neck]")).toBeVisible();
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  });

  test("when the timing is unclear only Step is offered, with its reason, and Next note is a big button", async ({ page }) => {
    await mount(page, { timing: "unclear" });
    await expect(page.getByText(/timing in this file is unclear/i)).toBeVisible();
    await expect(page.getByRole("radio", { name: "Time" })).toHaveCount(0);
    const next = (await page.getByRole("button", { name: "Next note" }).boundingBox()) ?? { width: 0, height: 0 };
    expect(next.height).toBeGreaterThanOrEqual(56);
    expect(next.width).toBeGreaterThanOrEqual(120);
    await expect(play(page)).toHaveScreenshot("step.png", SNAPSHOT);
  });

  test("a file with warnings has its import notes one tap away", async ({ page }) => {
    await mount(page, {
      play: {
        warningCount: 1,
        report: {
          status: "done",
          report: {
            format: "alphatex",
            tracks: [],
            defaultTrackId: "0",
            confidence: { sequence: 1, timing: 0.9, articulation: 0.6 },
            issues: [{ severity: "warn", code: "whammy-ignored", message: "The whammy bar was left out." }],
          },
          failure: null,
          message: null,
          tracks: [],
        },
      },
    });
    await page.getByRole("button", { name: "Import notes (1)" }).click();
    await expect(page.getByRole("dialog")).toContainText("The whammy bar was left out.");
    await expect(page.getByRole("dialog")).not.toContainText(/0\.\d/);
  });
});

test("Stage: one bar of tab, the chords large with their diagrams, the neck and the transport", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, CHORDS));
  await withSession(page, (s) => s.play.commands.seekBar(3));
  await page.keyboard.press("f");
  await expect(page.getByRole("group", { name: "Chord now" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Next chord" })).toBeVisible();
  await expect(page.locator('.op-ribbon[data-form="compact"]')).toBeVisible();
  const name = await page.locator(".op-card-now .op-card-name").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(name).toBeGreaterThanOrEqual(56);
  const neck = await box(page, "svg[data-neck]");
  expect(neck.height / 820).toBeGreaterThanOrEqual(0.45);
  await expect(play(page)).toHaveScreenshot("stage.png", SNAPSHOT);
});

test("a bass and a long title both fit", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, BASS));
  expect(await page.locator('[data-part="line"]').count()).toBe(4);
  await show(page, await add(page, LONG_TITLE));
  const title = await box(page, "h1");
  expect(title.x + title.width).toBeLessThanOrEqual(1180);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1180);
});

test("it holds 60 frames a second with the ribbon, the neck and a bend gauge all live", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, CHORDS));
  await withSession(page, (s) => s.play.commands.setSpeed(1));
  await withSession(page, (s) => s.play.commands.play());
  const result = await page.evaluate(
    () =>
      new Promise<{ fps: number; longest: number; frames: number }>((resolve) => {
        const times: number[] = [];
        const step = (at: number): void => {
          times.push(at);
          if (at - (times[0] ?? at) < 4000) requestAnimationFrame(step);
          else {
            const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
            resolve({ fps: (1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0), longest: Math.max(...gaps), frames: times.length });
          }
        };
        requestAnimationFrame(step);
      }),
  );
  expect(result.fps).toBeGreaterThan(58);
  expect(result.longest).toBeLessThan(50);
});

for (const size of [
  { name: "phone", width: 390, height: 844 },
  { name: "phone-landscape", width: 844, height: 390 },
]) {
  test(`at ${size.width} by ${size.height} nothing runs off the screen`, async ({ page }) => {
    await page.setViewportSize(size);
    await openApp(page);
    await show(page, await add(page, CHORDS));
    const over = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      inner: window.innerWidth,
      // Whatever sticks out, outside the neck and the ribbon (both clip their own), by name.
      outside: [...document.querySelectorAll(".play *")]
        .filter((el) => !el.closest(".play-neck, .op-ribbon") && el.getBoundingClientRect().right > window.innerWidth + 1)
        .map((el) => `${el.tagName.toLowerCase()}.${String(el.getAttribute("class") ?? "")}`)
        .slice(0, 8),
    }));
    expect(over.outside).toEqual([]);
    expect(over.width).toBeLessThanOrEqual(over.inner);
    for (const name of ["Play", "Loop this bar"]) await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    if (size.name === "phone") await expect(play(page)).toHaveScreenshot("narrow.png", SNAPSHOT);
  });
}
