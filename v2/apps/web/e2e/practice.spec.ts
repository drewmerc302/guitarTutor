import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Pass, Scenario } from "../test/practice/support/mount";
import { goTopic, openApp, withSession } from "./support/app";
import { settled } from "./support/layout";

/**
 * The Practice page (UX-04a) in a real browser: a committed picture of its
 * states, what a tap, a key and a field do to the session, the transport at
 * every size, and how a running drill holds up. The states that are hard to
 * reach are drawn on a fake session; the drills themselves run on the page's
 * real one. The baselines are macOS headless Chromium, like those of
 * neck.spec.ts.
 */
// Wide enough for the transport to hold everything in its row, as on a desk; the tests of More set their own size.
test.use({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;

type Mounts = typeof import("../test/practice/support/mount");

/** Calls one of the page-side functions; the dev server may reload the page once while it finds dependencies, so retry then. */
async function call<K extends keyof Mounts & string>(page: Page, name: K, ...args: Parameters<Mounts[K]>): Promise<Awaited<ReturnType<Mounts[K]>>> {
  const expression = `import("/test/practice/support/mount.tsx").then((m) => m.${name}(${args.map((a) => JSON.stringify(a) ?? "undefined").join(", ")}))`;
  for (let attempt = 1; ; attempt++) {
    try {
      if (page.url() === "about:blank") await page.goto("/#/harness");
      const result = await page.evaluate<Awaited<ReturnType<Mounts[K]>>>(expression);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return result;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
      await page.goto("/#/harness").catch(() => undefined);
    }
  }
}

const scenario = (page: Page, name: Scenario): Promise<void> => call(page, "mountScenario", name);
const screen = (page: Page): Locator => page.locator('[data-screen="practice"]');
const told = async (page: Page): Promise<readonly { screen: string; command: string; args: readonly unknown[] }[]> => call(page, "calls");
const lastCall = async (page: Page): Promise<{ command: string; args: readonly unknown[] } | undefined> => (await told(page)).at(-1);
const box = async (at: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await at.boundingBox();
  if (b === null) throw new Error("not drawn");
  return b;
};
const transport = (page: Page): Locator => page.locator('[data-part="transport"]');
/** Opens More, which holds what is set once and left. */
const openMore = (page: Page): Promise<void> => page.locator('[data-part="more"]').click();
const tempoBox = (page: Page): Locator => page.getByRole("textbox", { name: "Tempo in beats per minute" });
const start = (page: Page, name: RegExp | string = /^Start /): Locator => page.getByRole("button", { name });
/** The name of what is practiced: the title over the middle of the page, whichever kind it is. */
const drillName = (page: Page): Locator => page.locator(".explore-title");

/** The real app on Practice, with its first drill. */
async function openPractice(page: Page): Promise<void> {
  await openApp(page, { hash: "#/practice/scales" });
  await expect(drillName(page)).toBeVisible();
}

/** Goes to the page of a kind of drill. */
async function pick(page: Page, kind: "Scale" | "Progression" | "All 12 keys" | "Click"): Promise<void> {
  await goTopic(page, ({ Scale: "scales", Progression: "progressions", "All 12 keys": "keys", Click: "metronome" } as const)[kind]);
}

test.describe("pictures", () => {
  test("the drill page on a first visit", async ({ page }) => {
    await scenario(page, "exercise");
    await expect(screen(page)).toHaveScreenshot("exercises.png", SNAPSHOT);
  });

  test("a drill this view cannot make", async ({ page }) => {
    await scenario(page, "exercise-cannot");
    await expect(screen(page)).toHaveScreenshot("exercise-cannot.png", SNAPSHOT);
  });

  test("the click, running", async ({ page }) => {
    await scenario(page, "playing");
    await expect(screen(page)).toHaveScreenshot("metronome.png", SNAPSHOT);
  });

  test("the click with the speed trainer, silent bars and the timer", async ({ page }) => {
    await scenario(page, "trainer");
    await expect(screen(page)).toHaveScreenshot("metronome-trainer.png", SNAPSHOT);
  });

  for (const name of ["strumming-rock", "strumming-blues", "strumming-minor-blues", "strumming-andalusian"] as const) {
    test(`a progression: ${name}`, async ({ page }) => {
      await scenario(page, name);
      await expect(screen(page)).toHaveScreenshot(`${name}.png`, SNAPSHOT);
    });
  }

  test("the history", async ({ page }) => {
    await scenario(page, "log");
    await expect(screen(page)).toHaveScreenshot("log.png", SNAPSHOT);
  });

  test("the history on a first visit", async ({ page }) => {
    await scenario(page, "log-empty");
    await expect(screen(page)).toHaveScreenshot("log-empty.png", SNAPSHOT);
  });

  test("a narrow window", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await scenario(page, "playing");
    await expect(screen(page)).toHaveScreenshot("metronome-narrow.png", SNAPSHOT);
  });
});

test.describe("one page, and a transport that stays", () => {
  test("at 1180 by 820 it stays at the top of the rail while the choices under it scroll", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    await openPractice(page);
    await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
    await expect(page.locator('[data-part="patterns"]')).toBeVisible();
    for (const to of [0, 300, 100000]) {
      await page.locator(".explore-rail").evaluate((rail, y) => rail.scrollTo(0, y), to);
      const b = await box(start(page));
      expect(b.y, `scrolled to ${String(to)}`).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height, `scrolled to ${String(to)}`).toBeLessThanOrEqual(260);
    }
  });
});

test.describe("the transport", () => {
  test("Start names the drill, and becomes Stop while it sounds", async ({ page }) => {
    await openPractice(page);
    await start(page, "Start A minor pentatonic, box 1").click();
    await expect(page.getByRole("button", { name: "Stop A minor pentatonic, box 1" })).toBeVisible();
    expect(await withSession(page, (s) => s.practice.getState().playing)).toBe("scale");
    await page.getByRole("button", { name: /^Stop / }).click();
    await expect(start(page, "Start A minor pentatonic, box 1")).toBeVisible();
    expect(await withSession(page, (s) => s.practice.getState().playing)).toBeNull();
  });

  test("steps of 5 for a press, steps of 1 for a hold, and the number typed where it stands", async ({ page }) => {
    await openPractice(page);
    await expect(tempoBox(page)).toHaveValue("80");
    await page.getByRole("button", { name: /^\+5 bpm faster/ }).click();
    await expect(tempoBox(page)).toHaveValue("85");
    await page.getByRole("button", { name: /^\u22125 bpm slower/ }).click();
    await page.getByRole("button", { name: /^\u22125 bpm slower/ }).click();
    await expect(tempoBox(page)).toHaveValue("75");
    // A hold goes on in single steps and its release adds no step of 5.
    const up = page.getByRole("button", { name: /^\+5 bpm faster/ });
    const b = await box(up);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(1100);
    await page.mouse.up();
    const held = Number(await tempoBox(page).inputValue());
    expect(held).toBeGreaterThanOrEqual(78);
    expect(held).toBeLessThanOrEqual(75 + 10);
    expect((held - 75) % 5 === 0 && held - 75 <= 5).toBe(false);
    await tempoBox(page).fill("132");
    await tempoBox(page).press("Enter");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(132);
    await tempoBox(page).fill("999");
    await tempoBox(page).press("Enter");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(400);
    await tempoBox(page).fill("60");
    await tempoBox(page).press("Escape");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(400);
    await expect(page.locator('[data-part="status"]')).toHaveText(/Tempo/);
  });

  test("Tap sets the tempo from two taps", async ({ page }) => {
    await openPractice(page);
    // Two taps 500 ms apart, timed inside the page so a busy test machine cannot stretch the gap.
    await page.getByRole("button", { name: "Tap", exact: true }).evaluate(
      (tap: HTMLElement) =>
        new Promise<void>((done) => {
          tap.click();
          setTimeout(() => {
            tap.click();
            done();
          }, 500);
        }),
    );
    const tempo = await withSession(page, (s) => s.practice.getState().tempo);
    expect(tempo).toBeGreaterThan(105);
    expect(tempo).toBeLessThan(135);
  });

  test("speed up by itself is in More, with its numbers", async ({ page }) => {
    await openPractice(page);
    await openMore(page);
    const sheet = page.getByRole("dialog", { name: "More" });
    await settled(page);
    await sheet.getByRole("checkbox", { name: /Speed up by itself/ }).check({ force: true });
    await sheet.getByRole("button", { name: /Increase add/ }).click();
    // A lap of this drill is three bars, so the trainer counts six.
    expect(await withSession(page, (s) => s.practice.getState().metronome.trainer)).toMatchObject({ step: 6, everyBars: 6 });
  });

  test("count-in and click are toggles that reach the session", async ({ page }) => {
    await openPractice(page);
    await page.getByRole("checkbox", { name: /Count-in/ }).check({ force: true });
    expect(await withSession(page, (s) => s.practice.getState().countIn)).toBe(true);
    await page.getByRole("checkbox", { name: /^Click/ }).uncheck({ force: true });
    expect(await withSession(page, (s) => s.practice.getState().click)).toBe(false);
  });

  test("See it as a song is in More for every kind of drill and opens it", async ({ page }) => {
    await openPractice(page);
    const open = page.getByRole("dialog", { name: "More" }).getByRole("button", { name: "See it as a song" });
    for (const kind of ["scale", "strumming", "keys"] as const) {
      await withSession(page, (s, k) => s.practice.commands.changeDrill(k), kind);
      await openMore(page);
      await expect(open).not.toHaveAttribute("aria-disabled", "true");
      if (kind !== "keys") await page.keyboard.press("Escape");
    }
    await open.click();
    await expect(page).toHaveURL(/#\/play/);
  });
});

test.describe("the kinds of drill", () => {
  test("picking up again brings back the drill, its tempo and its choices", async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => {
      s.practice.commands.setTempo(104);
      s.practice.commands.start("scale");
    });
    await page.waitForTimeout(300);
    await withSession(page, (s) => s.practice.commands.stop());
    await pick(page, "Click");
    await expect(tempoBox(page)).toHaveValue("104");
    await openMore(page);
    await page.getByRole("button", { name: "Pick up again" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /A minor pentatonic, box 1/ }).click();
    await expect(drillName(page)).toHaveText("A minor pentatonic, box 1 (E shape)");
    await expect(tempoBox(page)).toHaveValue("104");
  });

  test("a chord is strummed in a pattern picked on its page, and the old address of Strumming leads there", async ({ page }) => {
    await openApp(page, { hash: "#/practice/strumming" });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chords");
    await page.locator(".practice-pattern", { hasText: "Steady eighths" }).click();
    const slots = page.locator('[data-part="pattern-grid"] [data-part="slot"]');
    await expect(slots).toHaveCount(8);
    await start(page).click();
    await expect(slots.nth(3)).toHaveAttribute("aria-current", "true");
  });

  test("the arm of the metronome starts it and stops it", async ({ page }) => {
    await openApp(page, { hash: "#/practice/metronome" });
    await page.getByRole("button", { name: "Swinging arm: start the metronome" }).click();
    await expect(page.locator(".practice-arm")).toHaveAttribute("data-beat", "other");
    await page.getByRole("button", { name: "Swinging arm: stop the metronome" }).click();
    await expect(page.locator(".practice-arm")).toHaveAttribute("data-beat", "none");
  });
});

test.describe("each kind of drill, playing", () => {
  test("a scale lights its notes on the neck, and the neck holds its place", async ({ page }) => {
    await openPractice(page);
    const neck = page.locator('[data-screen="practice"] svg[data-neck]');
    const active = neck.locator('[data-marker][data-kind="active"]');
    await expect(active).toHaveCount(0);
    const at = await box(neck);
    await withSession(page, (s) => s.practice.commands.setTempo(240));
    await start(page).click();
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      await page.waitForTimeout(100);
      for (const key of await active.evaluateAll((els) => els.map((el) => el.getAttribute("data-key") ?? ""))) seen.add(key);
      expect(await box(neck)).toEqual(at);
    }
    expect(seen.size).toBeGreaterThan(3);
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("the keys: the key that sounds is named large, the next one faint, and they move", async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => {
      s.practice.commands.changeDrill("keys");
      s.practice.commands.setKeys({ thing: { kind: "chord", quality: "m", shape: "near", pace: 4 } });
      s.practice.commands.setTempo(240);
    });
    const now = page.locator(".practice-keyname-now");
    const next = page.locator('[data-part="next-key"]');
    await expect(now).toHaveText("Cm");
    // A box for each key: the one that sounds is marked, and a press goes there.
    const boxes = page.locator(".explore-shape");
    await expect(boxes).toHaveCount(12);
    await expect(boxes.first()).toHaveAttribute("aria-pressed", "true");
    await expect(next).toContainText("Fm");
    await expect(page.locator("svg[data-neck]")).toBeVisible();
    await start(page).click();
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(150);
      seen.add((await now.textContent()) ?? "");
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
    // The next key is fainter than the one that sounds.
    const [big, small] = await page.evaluate(() => [
      parseFloat(getComputedStyle(document.querySelector(".practice-keyname-now") as Element).fontSize),
      parseFloat(getComputedStyle(document.querySelector('[data-part="next-key"]') as Element).fontSize),
    ]);
    expect(big).toBeGreaterThan(small * 1.8);
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("a progression plays through its boxes: the one of now fills its bars, the next one is marked, and a press on a box starts there", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 860 });
    await openPractice(page);
    await pick(page, "Progression");
    await page.getByRole("radio", { name: /Twelve-bar blues/ }).click();
    await withSession(page, (s) => s.practice.commands.setTempo(240));
    const boxes = page.locator('[data-part="chords"] > li');
    await expect(boxes).toHaveCount(7);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    await start(page).click();
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      await page.waitForTimeout(100);
      const now = await page.evaluate(() => {
        const box = document.querySelector('[data-part="chords"] > li[aria-current]');
        // The coming chord is on the neck, dashed, in the last bar of the one of now alone.
        const coming = document.querySelector('[data-part="progression-neck"] svg [stroke-dasharray]') === null ? "" : " then the next";
        return box === null ? "" : `${box.querySelector('[data-part="name"]')?.textContent ?? ""} ${String(box.querySelectorAll("[data-done]").length)}${coming}`;
      });
      if (now !== "" && now !== seen.at(-1)) seen.push(now);
    }
    expect(seen.slice(0, 6)).toEqual(["A7 1", "A7 2", "A7 3", "A7 4 then the next", "D7 1", "D7 2 then the next"]);
    // A press on a box starts from its bar, and Start comes back to it.
    await page.getByRole("button", { name: "Play from bar 9, E7, 1 bar" }).click();
    const now = page.locator('[data-part="chords"] > li[aria-current]');
    await expect(now).toContainText("E7");
    await page.getByRole("button", { name: /^Stop / }).click();
    await expect(now).toHaveCount(0);
    await expect(boxes.nth(3)).toContainText("Start");
    await start(page).click();
    await expect(now).toContainText("E7");
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("the band: a beat brings the drums in for the click, each part has its level, and it is there on the next visit", async ({ page }) => {
    await openPractice(page);
    await pick(page, "Progression");
    const band = page.getByRole("group", { name: "Band" });
    const part = (name: string): Locator => band.getByRole("button", { name, exact: true });
    const click = page.getByRole("checkbox", { name: /^Click/ });
    const places = (): Promise<number[]> => band.locator("> *").evaluateAll((all) => all.map((e) => e.getBoundingClientRect().x));
    const before = await places();
    await expect(part("Drums")).toHaveAttribute("aria-pressed", "false");
    await expect(click).toBeChecked();
    await start(page).click();
    await band.getByRole("combobox", { name: "Beat" }).selectOption("Shuffle");
    await expect(part("Drums")).toHaveAttribute("aria-pressed", "true");
    await expect(click).not.toBeChecked();
    // A level that is moved is one to be heard.
    await band.getByRole("slider", { name: "Bass level" }).fill("60");
    await expect(part("Bass")).toHaveAttribute("aria-pressed", "true");
    await part("Guitar").click();
    await expect(part("Guitar")).toHaveAttribute("aria-pressed", "false");
    expect(await places()).toEqual(before);
    await expect(page.locator("[data-part=chords] > li[aria-current]")).toHaveCount(1);
    await page.getByRole("button", { name: /^Stop / }).click();
    await page.reload();
    await expect(band.getByRole("combobox", { name: "Beat" })).toHaveValue("shuffle");
    await expect(band.getByRole("slider", { name: "Bass level" })).toHaveValue("60");
    await expect(part("Guitar")).toHaveAttribute("aria-pressed", "false");
  });

  test("a chord is dragged in among the boxes, beside the same chord it makes that one longer, and a box is dragged to another place", async ({ page }) => {
    await openPractice(page);
    await pick(page, "Progression");
    const boxes = page.locator(".practice-box");
    const drag = async (from: Locator, to: Locator, side: "left" | "right"): Promise<void> => {
      const [a, b] = [await from.boundingBox(), await to.boundingBox()];
      if (a === null || b === null) throw new Error("nothing to drag");
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(side === "left" ? b.x + 8 : b.x + b.width - 8, b.y + b.height / 2, { steps: 5 });
      await expect(page.locator(".practice-box[data-drop]")).toHaveCount(1);
      await page.mouse.up();
    };
    const names = (): Promise<string[]> => boxes.evaluateAll((all) => all.map((b) => `${b.querySelector("[data-part=name]")?.textContent ?? ""} ${String(b.querySelectorAll("[data-part=bars] > span").length)}`));
    await expect(boxes).toHaveCount(3);
    await drag(page.getByRole("button", { name: "Add F#m, vi" }), boxes.nth(1), "left");
    await expect.poll(names).toEqual(["A 1", "F#m 1", "D 1", "E 1"]);
    await drag(page.getByRole("button", { name: "Add A, I" }), boxes.nth(0), "right");
    await expect.poll(names).toEqual(["A 2", "F#m 1", "D 1", "E 1"]);
    await drag(boxes.nth(1), boxes.nth(3), "right");
    await expect.poll(names).toEqual(["A 2", "D 1", "E 1", "F#m 1"]);
    // Letting go is not also a press on the box: nothing plays.
    await expect(start(page)).toBeVisible();
    await expect(page.locator("[data-part=drill-name]")).toHaveText("Your progression");
  });

  test("a progression as triads on three strings in the middle of the neck, with the neck in the room under the chords", async ({ page }) => {
    await page.setViewportSize({ width: 1866, height: 1330 });
    await openPractice(page);
    await pick(page, "Progression");
    await withSession(page, (s) => s.practice.commands.setStrumProgression("twelve-bar-blues"));
    const rail = page.locator(".practice-prog");
    await expect(rail.getByRole("radio", { name: "D G B" })).toHaveCount(0);
    for (const name of ["Triads", "D G B", "Middle 5–9"]) await rail.locator("label", { hasText: name }).click();
    await expect(page.locator('[data-part="chords"] > li').first().locator(".practice-box-head")).toHaveText("I7A7as A");
    const neck = page.locator("[data-part=\"progression-neck\"]");
    await expect(neck.locator("svg")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    await expect(page).toHaveScreenshot("progression-triads.png");
    // A lower window keeps the chords and the arrows, and leaves the neck out.
    await page.setViewportSize({ width: 1440, height: 640 });
    await expect(neck).toHaveCount(0);
    await expect(page.locator('[data-part="chords"] svg[data-chord]')).toHaveCount(7);
  });

  test("the click shows its beat in the grid, the bar and the time, and stops", async ({ page }) => {
    await openPractice(page);
    await pick(page, "Click");
    await withSession(page, (s) => s.practice.commands.setTempo(240));
    await start(page).click();
    await expect(page.locator('[data-part="accent-grid"] [data-current]')).toHaveCount(1, { timeout: 4000 });
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      seen.add(await page.locator('[data-part="accent-grid"] [data-current]').evaluate((el) => el.getAttribute("aria-label") ?? ""));
      await page.waitForTimeout(60);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
    await expect(page.locator('[data-part="readout"]')).toContainText(/Bar [2-9]/, { timeout: 4000 });
    await page.getByRole("button", { name: /^Stop / }).click();
    await expect(page.locator('[data-part="accent-grid"] [data-current]')).toHaveCount(0);
  });

  test("the accent grid is one stop for Tab, takes the arrow keys, and says that a press changes the loudness", async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => s.practice.commands.changeDrill("click"));
    const grid = page.getByRole("group", { name: "Loudness of each click" });
    await expect(grid).toHaveAccessibleDescription(/Press a click to make it louder or softer/);
    const stops = grid.locator("button:not([tabindex='-1'])");
    await expect(stops).toHaveCount(1);
    const first = grid.getByRole("button").first();
    await first.focus();
    await page.keyboard.press("ArrowRight");
    await expect(grid.getByRole("button").nth(1)).toBeFocused();
    await page.keyboard.press("End");
    await expect(grid.getByRole("button").last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(first).toHaveAccessibleName("Beat 1: normal");
  });
});

test.describe("the history", () => {
  test("is in More, and has a way back", async ({ page }) => {
    await openPractice(page);
    await openMore(page);
    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("History");
    await expect(page.locator('[data-part="empty-log"]')).toContainText("logged by itself");
    await page.getByRole("button", { name: "Back to the drill" }).click();
    await expect(drillName(page)).toBeVisible();
  });

  test("lists what the app wrote, and any entry can be deleted", async ({ page }) => {
    await scenario(page, "log");
    const entries = page.locator('[data-part="entry"]');
    await expect(entries).toHaveCount(3);
    await expect(entries.first()).toContainText("A minor pentatonic, box 1");
    await expect(entries.first()).toContainText("80 to 96 bpm");
    await page.getByRole("button", { name: /^Delete: Strumming Em/ }).click();
    expect(await lastCall(page)).toMatchObject({ command: "deleteEntry", args: ["e2"] });
  });

  test("a session by hand, the note, and taking today out", async ({ page }) => {
    await scenario(page, "log");
    await page.getByLabel("Minutes", { exact: true }).fill("25");
    await page.getByLabel("What you worked on", { exact: true }).fill("Scales");
    await page.getByRole("button", { name: "Log a session" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "logSession", args: [25, "Scales"] });
    const note = page.getByLabel("Note for next time", { exact: true });
    await note.fill("slower");
    await note.press("Enter");
    expect(await lastCall(page)).toMatchObject({ command: "setNextSessionNote", args: ["slower"] });
    await page.getByRole("button", { name: /Take today out/ }).click();
    expect(await lastCall(page)).toMatchObject({ command: "undoToday" });
  });

  test("a day of the heatmap is read out in words, with the arrow keys and under the pointer", async ({ page }) => {
    await scenario(page, "log");
    const today = page.getByRole("button", { name: "Mon 2026-12-21: 25 minutes" });
    await expect(today).toHaveAttribute("aria-current", "date");
    await today.focus();
    await page.keyboard.press("ArrowLeft");
    const readout = page.locator('[data-part="day-readout"]');
    await expect(readout).toHaveText(/^\w{3} \d{4}-\d{2}-\d{2}: (no practice|\d+ minutes?)$/);
    const before = await readout.textContent();
    await page.keyboard.press("ArrowDown");
    await expect(readout).not.toHaveText(before ?? "");
    await page.getByRole("button", { name: /^Sun 2026-12-20/ }).hover();
    await expect(readout).toHaveText(/^Sun 2026-12-20/);
  });

  test("a heatmap week has its ends on Home and End, and four weeks on Page Up and Page Down", async ({ page }) => {
    await scenario(page, "log");
    const at = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-date") ?? null);
    await page.locator('button[data-date="2026-12-16"]').focus();
    await page.keyboard.press("Home");
    expect(await at()).toBe("2026-12-14");
    await page.keyboard.press("End");
    expect(await at()).toBe("2026-12-20");
    await page.keyboard.press("PageUp");
    expect(await at()).toBe("2026-11-22");
  });

  test("what is missing is said under the box, and the cursor goes there", async ({ page }) => {
    await openPractice(page);
    await openMore(page);
    await page.getByRole("button", { name: "History" }).click();
    const minutes = page.getByLabel("Minutes", { exact: true });
    await page.getByRole("button", { name: "Log a session" }).click();
    await expect(minutes).toBeFocused();
    await expect(minutes).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await minutes.fill("25");
    await minutes.press("Enter");
    await expect(page.getByLabel("What you worked on", { exact: true })).toBeFocused();
    await page.getByLabel("What you worked on", { exact: true }).fill("Scales");
    await page.getByLabel("What you worked on", { exact: true }).press("Enter");
    await expect(page.locator('[data-part="status"]')).toHaveText("25 minutes of Scales logged.");
    await expect(page.locator('[data-part="entry"]').first()).toContainText("Scales");
    await page.getByRole("button", { name: "Take today out of the log" }).click();
    await expect(page.locator('[data-part="status"]')).toHaveText("Today is taken out of the log.");
  });
});

test.describe("opening Practice", () => {
  test("it opens on the drill it was left on, at its tempo, after a reload", async ({ page }) => {
    await openPractice(page);
    await pick(page, "All 12 keys");
    const name = await drillName(page).innerText();
    await tempoBox(page).fill("111");
    await tempoBox(page).press("Enter");
    await page.waitForTimeout(100);
    await page.goto("/#/library");
    await page.reload();
    await page.goto("/#/practice/keys");
    await expect(drillName(page)).toHaveText(name);
    await expect(tempoBox(page)).toHaveValue("111");
  });

  test("a view that has no exercise says so, and Start is held back but keeps the focus; one that has one plays on the same neck", async ({ page }) => {
    await openApp(page, { hash: "#/practice/scales" });
    await withSession(page, (s) => s.explore.commands.setIntervalFilter("b3, 5"));
    await expect(page.locator('[data-part="why-held"]')).toContainText("Intervals have no drill to start");
    await start(page).focus();
    await expect(start(page)).toHaveAttribute("aria-disabled", "true");
    await expect(start(page)).toBeFocused();
    await withSession(page, (s) => s.explore.commands.setLens({ type: "chord", quality: "maj" }));
    await start(page).click();
    await expect(page.locator('[data-screen="practice"] svg[data-neck] [data-marker][data-kind="active"]').first()).toBeVisible();
    await expect(page.locator("svg[data-neck]")).toHaveCount(1);
    await page.getByRole("button", { name: /^Stop / }).click();
  });
});

/** Everything the status line says from now on, in order. */
async function listen(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { said: string[] };
    w.said = [];
    const line = document.querySelector('[data-part="status"]');
    if (line !== null) new MutationObserver(() => w.said.push((line.textContent ?? "").replace(/\u00a0/g, ""))).observe(line, { childList: true, characterData: true, subtree: true });
  });
}
const said = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { said: string[] }).said);

test.describe("what is said while the page is used", () => {
  test("a tempo is said once, a moment after the last step, whether or not a drill sounds", async ({ page }) => {
    await openPractice(page);
    await listen(page);
    const faster = page.getByRole("button", { name: /^\+5 bpm faster/ });
    for (let i = 0; i < 3; i++) await faster.click();
    await expect.poll(() => said(page)).toEqual(["Tempo 95 bpm"]);
    await start(page).click();
    await expect(page.getByRole("button", { name: /^Stop / })).toBeVisible();
    await faster.click();
    await faster.click();
    await expect.poll(async () => (await said(page)).at(-1), { timeout: 3000 }).toBe("Tempo 105 bpm");
    expect((await said(page)).filter((t) => t.startsWith("Tempo"))).toEqual(["Tempo 95 bpm", "Tempo 105 bpm"]);
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("starting and stopping are each said once", async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => s.practice.commands.setTempo(90));
    await page.waitForTimeout(700);
    await listen(page);
    await start(page).click();
    await expect.poll(() => said(page)).toEqual(["Started A minor pentatonic, box 1 at 90 bpm"]);
    await page.getByRole("button", { name: /^Stop / }).click();
    await expect.poll(() => said(page)).toEqual(["Started A minor pentatonic, box 1 at 90 bpm", "Stopped"]);
  });

  test("a typed tempo says what became of it: kept, clamped, or not a number", async ({ page }) => {
    await openPractice(page);
    await listen(page);
    await tempoBox(page).fill("999");
    await tempoBox(page).press("Enter");
    await expect.poll(() => said(page)).toEqual(["999 is too fast. Tempo set to 400 bpm."]);
    await tempoBox(page).fill("5");
    await tempoBox(page).press("Enter");
    await expect.poll(async () => (await said(page)).at(-1)).toBe("5 is too slow. Tempo set to 20 bpm.");
    await tempoBox(page).fill(".");
    await tempoBox(page).press("Enter");
    await expect.poll(async () => (await said(page)).at(-1)).toBe("That is not a tempo. Tempo stays 20 bpm.");
    await expect(tempoBox(page)).toHaveValue("20");
  });

  test("picking a drill up again says it too, where the page can be heard", async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => {
      s.practice.commands.start("scale");
    });
    await page.waitForTimeout(300);
    await withSession(page, (s) => s.practice.commands.stop());
    await pick(page, "Click");
    await listen(page);
    await openMore(page);
    await page.getByRole("button", { name: "Pick up again" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /A minor pentatonic, box 1/ }).click();
    await expect.poll(async () => (await said(page)).at(-1)).toMatch(/^Now practicing A minor pentatonic, box 1/);
  });
});

test.describe("the tempo box, for a reader and a keyboard", () => {
  test("names its range, and the arrow keys move it by 1 and, with Shift, by 5", async ({ page }) => {
    await openPractice(page);
    await expect(tempoBox(page)).toHaveAccessibleDescription(/20 to 400/);
    await tempoBox(page).focus();
    await page.keyboard.press("ArrowUp");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(81);
    await page.keyboard.press("Shift+ArrowUp");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(86);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(80);
    await expect(tempoBox(page)).toHaveValue("80");
    await expect(tempoBox(page)).toBeFocused();
  });

  test("the step buttons are named by what they show, and say how to hold them", async ({ page }) => {
    await openPractice(page);
    const faster = page.getByRole("button", { name: "+5 bpm faster", exact: true });
    await expect(faster).toHaveAccessibleDescription(/Hold for steps of 1 bpm/);
    await expect(page.getByRole("button", { name: "\u22125 bpm slower", exact: true })).toBeVisible();
  });

  test("a hold that ends outside the button does not swallow the next press", async ({ page }) => {
    await openPractice(page);
    const up = page.getByRole("button", { name: /^\+5 bpm faster/ });
    const b = await box(up);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(700);
    await page.mouse.move(b.x + b.width / 2, b.y - 120);
    await page.mouse.up();
    const after = await withSession(page, (s) => s.practice.getState().tempo);
    expect(after).toBeGreaterThan(80);
    await up.click();
    expect(await withSession(page, (s) => s.practice.getState().tempo)).toBe(after + 5);
    for (const name of [/^\+5 bpm faster/, /^\u22125 bpm slower/]) {
      const style = await page.getByRole("button", { name }).evaluate((el) => ({ touch: getComputedStyle(el).touchAction, callout: getComputedStyle(el).getPropertyValue("-webkit-touch-callout") }));
      expect(style.touch).toBe("manipulation");
      expect(["none", ""]).toContain(style.callout);
    }
  });
});

test.describe("the disabled controls give their reasons", () => {
  test("a drill that cannot be made: Start and See it as a song say so", async ({ page }) => {
    await openApp(page, { hash: "#/practice/scales" });
    await withSession(page, (s) => s.explore.commands.setIntervalFilter("b3, 5"));
    await expect(start(page)).toHaveAccessibleDescription(/Intervals have no drill to start/);
    await expect(page.locator("#" + (await start(page).getAttribute("aria-describedby")))).toBeVisible();
    await openMore(page);
    await expect(page.getByRole("button", { name: "See it as a song" })).toHaveAccessibleDescription(/Intervals have no drill to start/);
  });
});

test.describe("the transport and the title, in large text and a narrow window", () => {
  test("at 200 percent text the row does not run past the bar: what does not fit is in More", async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openPractice(page);
    await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
    await page.waitForTimeout(300);
    const row = transport(page);
    expect(await row.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test("a title that is long goes on a second line, whole, and the keys' key name is a part of the title line", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 900 });
    await openPractice(page);
    expect(await drillName(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1000, height: 510 });
    await pick(page, "All 12 keys");
    const head = page.locator(".practice-head");
    await expect(head.locator('[data-part="key-name"]')).toBeVisible();
    const [k, h] = [await box(head.locator('[data-part="key-name"]')), await box(head)];
    expect(k.y).toBeGreaterThanOrEqual(h.y - 1);
    expect(k.y + k.height).toBeLessThanOrEqual(h.y + h.height + 1);
  });
});

test.describe("moving between the drill and History", () => {
  test("the focus goes to the History heading, and back to More, which it was opened from", async ({ page }) => {
    await openPractice(page);
    await openMore(page);
    await page.getByRole("button", { name: "History" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "History" })).toBeFocused();
    await page.getByRole("button", { name: "Back to the drill" }).click();
    await expect(page.locator('[data-part="more"]')).toBeFocused();
  });
});

test.describe("the pinned transport", () => {
  test("never covers the control that has the focus", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 600 });
    await openPractice(page);
    await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
    const covered: string[] = [];
    await page.keyboard.press("Tab");
    for (let i = 0; i < 40; i++) {
      const hit = await page.evaluate(() => {
        const el = document.activeElement;
        const bar = document.querySelector('[data-part="transport"]');
        if (el === null || bar === null || bar.contains(el) || el.closest(".explore-rail") === null || el.closest(".topic-head") !== null) return null;
        const [a, t] = [el.getBoundingClientRect(), bar.getBoundingClientRect()];
        return a.top < t.bottom - 1 && a.bottom > t.top ? `${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent ?? "").slice(0, 30)} ${String(Math.round(a.top))} under ${String(Math.round(t.bottom))}` : null;
      });
      if (hit !== null) covered.push(hit);
      await page.keyboard.press(i < 25 ? "Tab" : "Shift+Tab");
    }
    expect(covered).toEqual([]);
  });

  test("where the rail is a band over the page it scrolls with it", async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 700 });
    await openPractice(page);
    await expect(transport(page)).toHaveCSS("position", "sticky");
    await page.setViewportSize({ width: 700, height: 700 });
    await expect(transport(page)).toHaveCSS("position", "static");
  });
});

test.describe("the neck", () => {
  const neck = (page: Page): Locator => page.locator('[data-screen="practice"] svg[data-neck]');

  test("the neck plays at 60 frames a second", { tag: "@slow" }, async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => {
      s.practice.commands.setTempo(240);
      (window as unknown as { told: number }).told = 0;
      s.practice.frame.subscribe(() => ((window as unknown as { told: number }).told += 1));
    });
    await start(page).click();
    await page.waitForTimeout(600);
    const out = await page.evaluate(
      (ms) =>
        new Promise<{ frames: number; fps: number; changed: number; longest: number; told: number }>((resolve) => {
          const svg = document.querySelector('[data-screen="practice"] svg[data-neck]');
          let changed = 0;
          let dirty = false;
          if (svg !== null) new MutationObserver(() => (dirty = true)).observe(svg, { subtree: true, attributes: true, childList: true, characterData: true });
          const stamps: number[] = [];
          const told0 = (window as unknown as { told: number }).told;
          const tick = (t: number): void => {
            if (dirty) changed++;
            dirty = false;
            stamps.push(t);
            if (t - (stamps[0] ?? t) < ms) requestAnimationFrame(tick);
            else {
              const gaps = stamps.slice(1).map((s, i) => s - (stamps[i] ?? s));
              resolve({ frames: stamps.length, fps: (1000 * gaps.length) / ((stamps.at(-1) ?? 0) - (stamps[0] ?? 0)), changed, longest: Math.max(...gaps), told: (window as unknown as { told: number }).told - told0 });
            }
          };
          requestAnimationFrame(tick);
        }),
      3000,
    );
    expect(out.fps).toBeGreaterThan(55);
    expect(out.longest).toBeLessThan(60);
    expect(out.changed).toBeGreaterThan(out.frames * 0.9);
    expect(out.told).toBeGreaterThan(out.frames * 0.9);
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("the keys drill holds 60 frames a second too", { tag: "@slow" }, async ({ page }) => {
    await openPractice(page);
    await withSession(page, (s) => {
      s.practice.commands.changeDrill("keys");
      s.practice.commands.setKeys({ thing: { kind: "chord", quality: "m", shape: "near", pace: 4 } });
      s.practice.commands.setTempo(240);
    });
    await start(page).click();
    await page.waitForTimeout(600);
    const fps = await page.evaluate(
      (ms) =>
        new Promise<{ fps: number; longest: number }>((resolve) => {
          const stamps: number[] = [];
          const tick = (t: number): void => {
            stamps.push(t);
            if (t - (stamps[0] ?? t) < ms) requestAnimationFrame(tick);
            else {
              const gaps = stamps.slice(1).map((s, i) => s - (stamps[i] ?? s));
              resolve({ fps: (1000 * gaps.length) / ((stamps.at(-1) ?? 0) - (stamps[0] ?? 0)), longest: Math.max(...gaps) });
            }
          };
          requestAnimationFrame(tick);
        }),
      3000,
    );
    expect(fps.fps).toBeGreaterThan(55);
    expect(fps.longest).toBeLessThan(60);
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("the rest of the page is not drawn again for every frame while the scale plays", { tag: "@slow" }, async ({ page }) => {
    await page.goto("/#/harness");
    await call(page, "mountLive");
    await start(page).click();
    await page.waitForTimeout(500);
    const pass = (await call(page, "watch", 3000)) as Pass;
    expect(pass.fps).toBeGreaterThan(55);
    // The commits are the neck and the tab, one each frame at most: not the whole page, which would be a good deal more.
    expect(pass.commits).toBeLessThan(pass.frames * 1.2);
    expect(pass.renderMs).toBeLessThan(900);
    await page.getByRole("button", { name: /^Stop / }).click();
  });

  test("the neck keeps the shape of a fretboard and the page does not scroll sideways, at every size", async ({ page }) => {
    for (const size of [
      { width: 1889, height: 1449 },
      { width: 1000, height: 510 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(size);
      await openPractice(page);
      const b = await box(neck(page));
      expect(b.height, `${String(size.width)}`).toBeGreaterThanOrEqual(150);
      expect(b.width / b.height, `${String(size.width)}`).toBeLessThanOrEqual(5);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${String(size.width)}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe("the click on the real session", () => {
  test("holds 60 frames a second, and the page is not drawn again every frame", { tag: "@slow" }, async ({ page }) => {
    await page.goto("/#/harness");
    await withSession(page, (s) => s.practice.commands.changeDrill("click"));
    await call(page, "mountLive");
    await withSession(page, (s) => {
      s.practice.commands.setTempo(240);
      s.practice.commands.setSubdivision(4);
      s.practice.commands.start("click");
    });
    await expect(page.getByRole("button", { name: /^Stop / })).toBeVisible();
    await page.waitForTimeout(500);
    const pass = (await call(page, "watch", 3000)) as Pass;
    // 240 beats a minute with four clicks a beat is sixteen clicks a second: 48 in the window, 3 seconds on the clock.
    expect(pass.fps).toBeGreaterThan(58);
    expect(pass.longest).toBeLessThan(50);
    expect(pass.commits).toBeLessThanOrEqual(48 + 3 + 6);
    expect(pass.commits).toBeLessThan(pass.frames / 2);
    expect(pass.renderMs).toBeLessThan(150);
    await withSession(page, (s) => s.practice.commands.stop());
  });

  test("a stopped page draws nothing at all", async ({ page }) => {
    await page.goto("/#/harness");
    await call(page, "mountLive");
    await page.waitForTimeout(300);
    const pass = (await call(page, "watch", 1500)) as Pass;
    expect(pass.commits).toBe(0);
  });
});

test("Space starts and stops the drill, also after a button was pressed with the mouse, and the neck of All 12 keys follows its notes", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await openApp(page);
  await goTopic(page, "keys");
  await page.getByRole("button", { name: "+5" }).click();
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: /^Stop / })).toBeVisible();
  // On a neck wider than its place the first notes go up past its right edge.
  await expect
    .poll(() => page.locator(".practice-neck-scroll").evaluate((e) => e.scrollLeft), { timeout: 10_000 })
    .toBeGreaterThan(0);
  await page.keyboard.press("Space");
  await expect(page.getByRole("button", { name: /^Start / })).toBeVisible();
});
