import { expect, test, type Locator, type Page } from "@playwright/test";
import type { Pass, Scenario } from "../test/practice/support/mount";
import { openApp, withSession } from "./support/app";

/**
 * The Practice screen in a real browser: a committed picture of its states, what
 * a tap, a key and a field do to the session, and how a running metronome holds
 * up. The states that are hard to reach are drawn on a fake session; the
 * metronome itself runs on the page's real one. The baselines are macOS
 * headless Chromium, like those of neck.spec.ts.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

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

/** The real app on the metronome: Practice opens on Exercises. */
async function openMetronome(page: Page): Promise<void> {
  await openApp(page, { hash: "#/practice" });
  await page.getByRole("tab", { name: "Metronome" }).click();
}

const scenario = (page: Page, name: Scenario): Promise<void> => call(page, "mountScenario", name);
const screen = (page: Page): Locator => page.locator('[data-screen="practice"]');
const told = async (page: Page): Promise<readonly { screen: string; command: string; args: readonly unknown[] }[]> => call(page, "calls");
const lastCall = async (page: Page): Promise<{ command: string; args: readonly unknown[] } | undefined> => (await told(page)).at(-1);
const tab = (page: Page, name: string): Locator => page.getByRole("tab", { name });
const box = async (at: Locator): Promise<{ x: number; y: number; width: number; height: number }> => {
  const b = await at.boundingBox();
  if (b === null) throw new Error("not drawn");
  return b;
};

test.describe("pictures", () => {
  test("the metronome, running", async ({ page }) => {
    await scenario(page, "playing");
    await expect(screen(page)).toHaveScreenshot("metronome.png", SNAPSHOT);
  });

  test("the metronome with the trainer, silent bars and the timer", async ({ page }) => {
    await scenario(page, "trainer");
    await expect(screen(page)).toHaveScreenshot("metronome-trainer.png", SNAPSHOT);
  });

  test("exercises", async ({ page }) => {
    await scenario(page, "exercise");
    await tab(page, "Exercises").click();
    await expect(screen(page)).toHaveScreenshot("exercises.png", SNAPSHOT);
  });

  test("an exercise this lens cannot make", async ({ page }) => {
    await scenario(page, "exercise-cannot");
    await tab(page, "Exercises").click();
    await expect(screen(page)).toHaveScreenshot("exercise-cannot.png", SNAPSHOT);
  });

  test("strumming, the pattern sounding", async ({ page }) => {
    await scenario(page, "strumming");
    await tab(page, "Strumming").click();
    await expect(screen(page)).toHaveScreenshot("strumming.png", SNAPSHOT);
  });

  for (const [name, picture] of [
    ["strumming-rock", "strumming-rock.png"],
    ["strumming-blues", "strumming-blues.png"],
    ["strumming-minor-blues", "strumming-minor-blues.png"],
    ["strumming-andalusian", "strumming-andalusian.png"],
  ] as const) {
    test(`strumming a progression: ${name}`, async ({ page }) => {
      await scenario(page, name);
      await tab(page, "Strumming").click();
      await expect(screen(page)).toHaveScreenshot(picture, SNAPSHOT);
    });
  }

  test("the log", async ({ page }) => {
    await scenario(page, "log");
    await tab(page, "Log").click();
    await expect(screen(page)).toHaveScreenshot("log.png", SNAPSHOT);
  });

  test("the log on a first visit", async ({ page }) => {
    await scenario(page, "log-empty");
    await tab(page, "Log").click();
    await expect(screen(page)).toHaveScreenshot("log-empty.png", SNAPSHOT);
  });

  test("a narrow window", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await scenario(page, "playing");
    await expect(screen(page)).toHaveScreenshot("metronome-narrow.png", SNAPSHOT);
  });
});

test.describe("size", () => {
  test("the tempo is the largest type on the screen, and Start is a 56 px target", async ({ page }) => {
    await scenario(page, "playing");
    const sizes = await page.evaluate(() => {
      const root = document.querySelector('[data-screen="practice"]');
      const found: { text: string; px: number }[] = [];
      const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
        const el = n.parentElement;
        if (el === null || (n.textContent ?? "").trim() === "" || el.getClientRects().length === 0) continue;
        found.push({ text: (n.textContent ?? "").trim(), px: parseFloat(getComputedStyle(el).fontSize) });
      }
      return found;
    });
    const tempo = await page.locator('[data-part="tempo"]').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(tempo).toBeGreaterThanOrEqual(96);
    expect(Math.max(...sizes.map((s) => s.px))).toBe(tempo);
    expect(sizes.filter((s) => s.px === tempo).map((s) => s.text)).toEqual(["90"]);
    expect((await box(page.getByRole("button", { name: "Stop" }))).height).toBeGreaterThanOrEqual(56);
  });

  for (const [width, height] of [
    [1180, 820],
    [390, 844],
    [844, 390],
  ] as const) {
    test(`every control is 44 px or more and nothing is cut off at ${String(width)} by ${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const [name, label] of [
        ["playing", "Metronome"],
        ["exercise", "Exercises"],
        ["strumming", "Strumming"],
        ["strumming-blues", "Strumming"],
        ["log", "Log"],
      ] as const) {
        await scenario(page, name);
        await tab(page, label).click();
        const small = await page.evaluate(() => {
          const out: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>('[data-screen="practice"] button, [data-screen="practice"] a, [data-screen="practice"] input, [data-screen="practice"] select')) {
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            // A radio or a box is drawn by its label, which is what is touched.
            const holder = el.closest("label") ?? el;
            const h = holder.getBoundingClientRect();
            if (h.width < 43.5 || h.height < 43.5) out.push(`${el.tagName} ${el.getAttribute("aria-label") ?? el.textContent ?? ""} ${String(Math.round(h.width))}x${String(Math.round(h.height))}`);
          }
          return out;
        });
        expect(small, `${label} at ${String(width)}`).toEqual([]);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `${label} sideways overflow at ${String(width)}`).toBeLessThanOrEqual(0);
      }
    });
  }

  test("the tempo and Start stay in view while a long tab is scrolled", async ({ page }) => {
    for (const [width, height] of [
      [1180, 820],
      [390, 844],
      [844, 390],
    ] as const) {
      await page.setViewportSize({ width, height });
      await scenario(page, "log");
      await tab(page, "Log").click();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      for (const target of [page.locator('[data-part="tempo"]'), page.getByRole("button", { name: "Start" })]) {
        const b = await box(target);
        expect(b.y, `${String(width)}`).toBeGreaterThanOrEqual(-1);
        expect(b.y + b.height, `${String(width)}`).toBeLessThanOrEqual(height + 1);
      }
    }
  });
});

test.describe("what the controls do", () => {
  test("Start, Stop, the steppers, the slider and tap tempo", async ({ page }) => {
    await scenario(page, "first-visit");
    await page.getByRole("button", { name: "Start the click" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "start", args: ["metronome"] });
    await page.getByRole("button", { name: "+1 bpm, faster" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setTempo", args: [91] });
    await page.getByRole("button", { name: "\u22121 bpm, slower" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setTempo", args: [89] });
    await page.getByRole("button", { name: "Tap tempo" }).click();
    const tap = await lastCall(page);
    expect(tap?.command).toBe("tap");
    expect(typeof tap?.args[0]).toBe("number");
    const typed = page.getByRole("textbox", { name: "Tempo in bpm, typed" });
    await typed.fill("132");
    await typed.press("Enter");
    expect(await lastCall(page)).toMatchObject({ command: "setTempo", args: [132] });
  });

  test("Start is about the open tool: the exercise, the strumming or the click, and says so", async ({ page }) => {
    await scenario(page, "exercise");
    await page.getByRole("button", { name: "Start the exercise" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "start", args: ["exercises"] });
    await tab(page, "Strumming").click();
    await page.getByRole("button", { name: "Start strumming" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "start", args: ["strumming"] });
    await tab(page, "Metronome").click();
    await page.getByRole("button", { name: "Start the click" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "start", args: ["metronome"] });
    await tab(page, "Log").click();
    await page.getByRole("button", { name: "Start the click" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "start", args: ["log"] });
  });

  test("another tool while something sounds stops it, once, and a tool changed at rest asks for nothing", async ({ page }) => {
    await scenario(page, "strumming");
    await tab(page, "Strumming").click();
    const before = (await told(page)).length;
    await tab(page, "Metronome").click();
    expect((await told(page)).slice(before).map((c) => c.command)).toEqual(["stop"]);
    await scenario(page, "first-visit");
    await tab(page, "Strumming").click();
    await tab(page, "Log").click();
    expect((await told(page)).map((c) => c.command)).not.toContain("stop");
  });

  test("a running metronome offers Stop", async ({ page }) => {
    await scenario(page, "playing");
    await page.getByRole("button", { name: "Stop" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "stop" });
  });

  test("a tap on a click cycles it; beats, subdivision, trainer, silent bars and timer reach the session", async ({ page }) => {
    await scenario(page, "first-visit");
    await page.getByRole("button", { name: "Beat 2: normal" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "cycleAccent", args: [1] });
    await page.getByRole("button", { name: "Increase beats in a bar" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setBeats", args: [5] });
    // Seven divisions are a list (UX-01a rule 4).
    await page.getByLabel("Divide each beat into", { exact: true }).selectOption({ label: "Triplets" });
    expect(await lastCall(page)).toMatchObject({ command: "setSubdivision", args: [3] });
    await page.getByRole("checkbox", { name: "Speed up by itself" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setTrainer", args: [{ step: 5, everyBars: 4, target: 120 }] });
    await page.getByRole("checkbox", { name: "Go silent for some bars" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setSilentBars", args: [{ play: 3, mute: 1 }] });
    await page.getByRole("radio", { name: "10 minutes" }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ command: "setTimer", args: [600] });
  });

  test("the trainer, silent bars and timer can be turned off again", async ({ page }) => {
    await scenario(page, "trainer");
    await page.getByRole("checkbox", { name: "Speed up by itself" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setTrainer", args: [null] });
    await page.getByRole("checkbox", { name: "Go silent for some bars" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setSilentBars", args: [null] });
    await page.getByRole("radio", { name: "No timer" }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ command: "setTimer", args: [null] });
  });

  test("the tabs take the arrow keys, and show one tool at a time", async ({ page }) => {
    await scenario(page, "first-visit");
    await tab(page, "Metronome").focus();
    await page.keyboard.press("ArrowRight");
    await expect(tab(page, "Log")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Home");
    await expect(tab(page, "Exercises")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-part="accent-grid"]')).toHaveCount(0);
    await expect(page.locator('[data-part="tempo"]')).toBeVisible();
    await page.keyboard.press("End");
    await expect(tab(page, "Log")).toHaveAttribute("aria-selected", "true");
  });

  test("an exercise: its settings, the nearest one when it cannot be made, saving and opening it", async ({ page }) => {
    await scenario(page, "exercise");
    await tab(page, "Exercises").click();
    await page.getByLabel("Pattern", { exact: true }).selectOption({ label: "Thirds" });
    expect(await lastCall(page)).toMatchObject({ command: "setExercise", args: [{ pattern: "thirds" }] });
    await page.getByRole("radio", { name: "Triplets" }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ command: "setExercise", args: [{ rhythm: "triplets" }] });
    await page.getByRole("radio", { name: "Down", exact: true }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ command: "setExercise", args: [{ direction: "down" }] });
    await page.getByLabel("Accents", { exact: true }).selectOption({ label: "On 2 and 4" });
    expect(await lastCall(page)).toMatchObject({ command: "setExercise", args: [{ accent: "backbeat" }] });
    await page.getByRole("button", { name: "Save to library" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "saveExercise" });
    await page.getByRole("button", { name: "Open in player" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "openInPlayer", args: ["exercise"] });
    await scenario(page, "exercise-cannot");
    await tab(page, "Exercises").click();
    await page.getByRole("button", { name: "Use straight notes" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "setExercise", args: [{ pattern: "straight" }] });
    await expect(page.getByRole("link", { name: "Choose another lens in Explore" })).toHaveAttribute("href", "#/explore");
  });

  test("strumming: the pattern, the chord, the preview, the tick and the player", async ({ page }) => {
    await scenario(page, "first-visit");
    await tab(page, "Strumming").click();
    await page.getByRole("radio", { name: /Steady eighths/ }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ command: "setPattern", args: ["S05"] });
    const chord = page.getByLabel("Chord", { exact: true });
    await chord.fill("Am7");
    await chord.press("Enter");
    expect(await lastCall(page)).toMatchObject({ command: "setStrumChord", args: ["Am7"] });
    await expect(page.getByRole("button", { name: "Hear it" })).toHaveCount(0);
    await page.getByRole("button", { name: "Start strumming" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "start", args: ["strumming"] });
    await page.getByRole("checkbox", { name: "I can play this" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "toggleDone", args: ["S01"] });
    await page.getByRole("button", { name: "Open in player" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "openInPlayer", args: ["strumming"] });
  });

  test("the log: a session by hand, the note, and taking today out", async ({ page }) => {
    await scenario(page, "log");
    await tab(page, "Log").click();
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
    await tab(page, "Log").click();
    const today = page.getByRole("button", { name: "Monday 21 December: 25 minutes" });
    await expect(today).toHaveAttribute("aria-current", "date");
    await today.focus();
    await page.keyboard.press("ArrowLeft");
    const readout = page.locator('[data-part="day-readout"]');
    await expect(readout).toHaveText(/^\w+ \d+ \w+: (no practice|\d+ minutes?)$/);
    const before = await readout.textContent();
    await page.keyboard.press("ArrowDown");
    await expect(readout).not.toHaveText(before ?? "");
    await page.getByRole("button", { name: /^Sunday 20 December/ }).hover();
    await expect(readout).toHaveText(/^Sunday 20 December/);
  });

  test("a heatmap week has its ends on Home and End, and four weeks on Page Up and Page Down", async ({ page }) => {
    await scenario(page, "log");
    await tab(page, "Log").click();
    const at = (): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-date") ?? null);
    await page.locator('button[data-date="2026-12-16"]').focus();
    await page.keyboard.press("Home");
    expect(await at()).toBe("2026-12-14");
    await page.keyboard.press("End");
    expect(await at()).toBe("2026-12-20");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    expect(await at()).toBe("2026-12-16");
    await page.keyboard.press("PageUp");
    expect(await at()).toBe("2026-11-18");
    await page.keyboard.press("PageDown");
    expect(await at()).toBe("2026-12-16");
  });
});

test.describe("strumming a progression", () => {
  const lane = (page: Page): Locator => page.getByRole("list", { name: "Chords of the progression" });
  const cells = (page: Page): Locator => lane(page).getByRole("listitem");
  const now = (page: Page): Locator => page.locator('[data-part="chord-now"]');
  const status = (page: Page): Locator => page.locator('[data-part="status"]');

  test("chooses what to strum, the progression and the key, and sends each choice to the session", async ({ page }) => {
    await scenario(page, "first-visit");
    await tab(page, "Strumming").click();
    await page.getByRole("radio", { name: "A progression" }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ screen: "practice", command: "setStrumWhat", args: ["progression"] });
    await scenario(page, "strumming-blues");
    await tab(page, "Strumming").click();
    await page.getByLabel("Progression", { exact: true }).selectOption({ value: "fifties" });
    expect(await lastCall(page)).toMatchObject({ screen: "practice", command: "setStrumProgression", args: ["fifties"] });
    await page.getByLabel("Key", { exact: true }).selectOption({ label: "E" });
    expect(await lastCall(page)).toMatchObject({ screen: "shell", command: "setKey", args: [{ letter: "E", accidental: 0 }, "ionian"] });
    await page.getByLabel("Mode", { exact: true }).selectOption({ value: "aeolian" });
    expect(await lastCall(page)).toMatchObject({ screen: "shell", command: "setKey", args: [{ letter: "A", accidental: 0 }, "aeolian"] });
    await page.getByRole("button", { name: "Save to library" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "saveStrumProgression" });
    await page.getByRole("button", { name: "Stop" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "stop" });
    await page.getByRole("button", { name: "Open in player" }).click();
    expect(await lastCall(page)).toMatchObject({ command: "openInPlayer", args: ["strumming"] });
    await page.getByRole("radio", { name: "One chord" }).click({ force: true });
    expect(await lastCall(page)).toMatchObject({ command: "setStrumWhat", args: ["chord"] });
  });

  test("marks the chord that sounds and shows its diagram, and a chord looked at does not take that from it", async ({ page }) => {
    await scenario(page, "strumming-blues");
    await tab(page, "Strumming").click();
    await expect(cells(page)).toHaveCount(12);
    await expect(lane(page).locator('[aria-current="step"]')).toHaveCount(1);
    await expect(cells(page).nth(4).locator('[aria-current="step"]')).toHaveCount(1);
    await expect(now(page)).toContainText("Chord 5 of 12");
    await expect(now(page)).toContainText("sounding now");
    await expect(page.locator("[data-chord]")).toHaveAttribute("aria-label", /^D7/);
    await cells(page).nth(0).getByRole("button").click();
    await expect(page.locator("[data-chord]")).toHaveAttribute("aria-label", /^D7/);
  });

  test("at rest the first chord is shown, and a chord looked at is shown with its diagram", async ({ page }) => {
    await scenario(page, "strumming-blues-quiet");
    await tab(page, "Strumming").click();
    await expect(lane(page).locator('[aria-current="step"]')).toHaveCount(0);
    await expect(now(page)).toContainText("Chord 1 of 12");
    await expect(page.locator("[data-chord]")).toHaveAttribute("aria-label", /^A7/);
    await cells(page).nth(8).getByRole("button").click();
    await expect(now(page)).toContainText("Chord 9 of 12");
    await expect(now(page)).not.toContainText("sounding");
    await expect(page.locator("[data-chord]")).toHaveAttribute("aria-label", /^E7/);
    await expect(cells(page).nth(8).getByRole("button")).toHaveAttribute("aria-pressed", "true");
  });

  test("with the keyboard: the choice by arrows, a chord by Enter or Space, and the focus is to be seen", async ({ page }) => {
    await scenario(page, "strumming-blues-quiet");
    await tab(page, "Strumming").click();
    await page.getByRole("radio", { name: "A progression" }).focus();
    await page.keyboard.press("ArrowUp");
    expect(await lastCall(page)).toMatchObject({ command: "setStrumWhat", args: ["chord"] });
    await cells(page).nth(0).getByRole("button").focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(now(page)).toContainText("Chord 3 of 12");
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement as Element).outlineWidth);
    expect(parseFloat(outline)).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Tab");
    await page.keyboard.press("Space");
    await expect(now(page)).toContainText("Chord 4 of 12");
  });

  test("on the real session: the chord that sounds moves round the blues, and nothing is said unless it is asked", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await withSession(page, (s) => {
      s.shell.commands.setKey({ letter: "A", accidental: 0 }, "ionian");
      s.practice.commands.setTempo(240);
    });
    await tab(page, "Strumming").click();
    await page.getByRole("radio", { name: "A progression" }).click({ force: true });
    await page.getByLabel("Progression", { exact: true }).selectOption({ value: "twelve-bar-blues" });
    await expect(cells(page)).toHaveCount(12);
    await page.evaluate(() => {
      const spoken: string[] = [];
      (window as unknown as { spoken: string[] }).spoken = spoken;
      const live = document.querySelector('[data-part="status"]');
      if (live !== null) new MutationObserver(() => spoken.push(live.textContent ?? "")).observe(live, { childList: true, characterData: true, subtree: true });
    });
    await page.getByRole("button", { name: "Start strumming" }).click();
    const seen: number[] = [];
    for (let i = 0; i < 70; i++) {
      await page.waitForTimeout(100);
      const at = await cells(page).evaluateAll((els) => els.findIndex((el) => el.querySelector('[aria-current="step"]') !== null));
      if (at >= 0 && seen.at(-1) !== at) seen.push(at);
    }
    expect(seen.length).toBeGreaterThanOrEqual(5);
    seen.forEach((at, i) => i > 0 && expect(at).toBe(((seen[i - 1] ?? 0) + 1) % 12));
    await expect(page.locator("[data-chord]")).toHaveCount(1);
    expect(await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)).toEqual([]);
    await page.getByRole("checkbox", { name: /Say each chord/ }).click();
    await page.evaluate(() => ((window as unknown as { spoken: string[] }).spoken.length = 0));
    await page.waitForTimeout(3300);
    const spoken = await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
    // Three bars at a bar a second: one thing said for each, and never twice for one chord.
    expect(spoken.length).toBeGreaterThanOrEqual(2);
    expect(spoken.length).toBeLessThanOrEqual(5);
    expect(spoken.every((text) => /\b(A7|D7|E7)\b/.test(text))).toBe(true);
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(status(page)).toBeAttached();
  });

  test("on the real session: it opens in the player as the progression, and is saved in the Library", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await withSession(page, (s) => s.shell.commands.setKey({ letter: "G", accidental: 0 }, "ionian"));
    await tab(page, "Strumming").click();
    await page.getByRole("radio", { name: "A progression" }).click({ force: true });
    await page.getByRole("button", { name: "Save to library" }).click();
    const rows = await withSession(page, async (s) => s.library.getState().rows.map((r) => [r.kind, r.title]));
    expect(rows).toEqual([["progression", "Three-chord rock (I-IV-V) in G major"]]);
    await page.getByRole("button", { name: "Open in player" }).click();
    await expect(page).toHaveURL(/#\/play/);
    expect(await withSession(page, (s) => s.play.getState().chordName)).toBe("G");
  });

  test("the chords hold still in a profile of what draws again: bars, not frames", async ({ page }) => {
    await page.goto("/#/harness");
    await call(page, "mountLive");
    await withSession(page, (s) => {
      s.shell.commands.setKey({ letter: "A", accidental: 0 }, "ionian");
      s.practice.commands.setTempo(240);
      s.practice.commands.setStrumWhat("progression");
      s.practice.commands.setStrumProgression("twelve-bar-blues");
    });
    await tab(page, "Strumming").click();
    await page.getByRole("button", { name: "Start strumming" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await page.waitForTimeout(500);
    const pass = (await call(page, "watch", 3000)) as Pass;
    expect(pass.fps).toBeGreaterThan(55);
    expect(pass.commits).toBeLessThan(pass.frames / 2);
    expect(pass.renderMs).toBeLessThan(250);
    await withSession(page, (s) => s.practice.commands.stop());
  });

  for (const [width, height] of [
    [1180, 820],
    [390, 844],
  ] as const) {
    test(`at 200 percent text the chords stay inside the window and 44 px high, at ${String(width)} by ${String(height)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await scenario(page, "strumming-blues");
      await tab(page, "Strumming").click();
      await page.addStyleTag({ content: "html { font-size: 200% !important; }" });
      const out = await page.evaluate(
        (w) => [...document.querySelectorAll<HTMLElement>('[data-screen="practice"] *')].filter((el) => el.getBoundingClientRect().right > w + 1 && el.getClientRects().length > 0).map((el) => `${el.tagName}.${el.className}`),
        width,
      );
      expect(out).toEqual([]);
      for (const b of await cells(page).getByRole("button").all()) expect((await box(b)).height).toBeGreaterThanOrEqual(43.5);
    });
  }
});

/** Makes the text 200 percent, as a player who sets it larger does; the window stays as it is. */
const bigText = (page: Page): Promise<unknown> => page.addStyleTag({ content: "html { font-size: 200% !important; }" });
type Rect = { x: number; y: number; width: number; height: number };
const overlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.describe("text at 200 percent", () => {
  test("the tempo, its buttons and Start stay clear of the accent grid at 1180 by 820", async ({ page }) => {
    await openMetronome(page);
    await bigText(page);
    const block = await box(page.getByRole("region", { name: "Tempo and start" }));
    const grid = await box(page.locator('[data-part="accent-grid"]'));
    expect(overlap(block, grid)).toBe(false);
    for (const part of [page.locator('[data-part="tempo"]'), page.getByRole("button", { name: "+1 bpm, faster" }), page.getByRole("button", { name: "Start" })]) {
      const b = await box(part);
      expect(b.x).toBeGreaterThanOrEqual(block.x - 1);
      expect(b.x + b.width).toBeLessThanOrEqual(block.x + block.width + 1);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });

  test("everything of the tempo is inside the window at 390 by 844", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMetronome(page);
    await bigText(page);
    // The header of the shell is the shell's own; what is Practice's must stay inside the window.
    const out = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('[data-screen="practice"] *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1 && el.getClientRects().length > 0).map((el) => `${el.tagName}.${el.className}`),
    );
    expect(out).toEqual([]);
    for (const name of ["\u22121 bpm, slower", "+1 bpm, faster", "Tap tempo", "Start"]) {
      const b = await box(page.getByRole("button", { name }));
      expect(b.x, name).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width, name).toBeLessThanOrEqual(390);
    }
    const tempo = await box(page.locator('[data-part="tempo"]'));
    expect(tempo.x + tempo.width).toBeLessThanOrEqual(390);
  });
});

test.describe("the bar that stays", () => {
  const barOf = (page: Page): Locator => page.getByRole("region", { name: "Tempo and start" });

  test("at 390 by 844 it stays, and a focused control is kept clear of it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMetronome(page);
    expect(await barOf(page).evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    const bar = await box(barOf(page));
    const padding = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop));
    expect(padding).toBeGreaterThanOrEqual(Math.floor(bar.height));
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.getByRole("button", { name: "Decrease beats in a bar" }).focus();
    const focused = await box(page.getByRole("button", { name: "Decrease beats in a bar" }));
    const barNow = await box(barOf(page));
    expect(barNow.y).toBeLessThanOrEqual(1);
    expect(focused.y).toBeGreaterThanOrEqual(barNow.y + barNow.height - 1);
  });

  test("at 640 by 360 it stays only while it takes a third of the height or less, and leaves room for what is focused", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await openMetronome(page);
    const bar = await box(barOf(page));
    expect(bar.height).toBeLessThanOrEqual(0.3 * 360);
    expect(await barOf(page).evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.getByRole("button", { name: "Decrease beats in a bar" }).focus();
    const barNow = await box(barOf(page));
    expect(barNow.y).toBeLessThanOrEqual(1);
    expect((await box(page.getByRole("button", { name: "Decrease beats in a bar" }))).y).toBeGreaterThanOrEqual(barNow.y + barNow.height - 1);
  });

  test("at 640 by 360 with text at 200 percent the bar would take over a third, so it scrolls like the rest of the page", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 360 });
    await openMetronome(page);
    await bigText(page);
    await expect.poll(() => barOf(page).evaluate((el) => getComputedStyle(el).position)).toBe("static");
    expect(await box(barOf(page)).then((b) => b.height)).toBeGreaterThan(0.3 * 360);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollPaddingTop)).not.toMatch(/[1-9]\d*px/);
  });

  test("at 1180 by 820 the column with the tempo stays beside a long tool", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    expect(await page.locator(".practice-side").evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
  });
});

test.describe("what is wrong stands under its field", () => {
  const minutes = (page: Page): Locator => page.getByLabel("Minutes", { exact: true });
  const worked = (page: Page): Locator => page.getByLabel("What you worked on", { exact: true });
  const said = (field: Locator): Promise<string> =>
    field.evaluate((el) =>
      (el.getAttribute("aria-describedby") ?? "")
        .split(" ")
        .map((id) => document.getElementById(id))
        .filter((n): n is HTMLElement => n !== null && n.classList.contains("op-field-error"))
        .map((n) => n.textContent ?? "")
        .join(""),
    );

  test("the log says what is missing under the box, puts the cursor there, and asks for both boxes", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await tab(page, "Log").click();
    await expect(minutes(page)).toHaveAttribute("required", "");
    await expect(worked(page)).toHaveAttribute("required", "");
    await page.getByRole("button", { name: "Log a session" }).click();
    await expect(minutes(page)).toBeFocused();
    await expect(minutes(page)).toHaveAttribute("aria-invalid", "true");
    expect((await said(minutes(page))).trim()).toBe("Say how many minutes you practised.");
    await expect(page.getByRole("alert")).toHaveCount(0);
    // The same words again must still be announced: the live region has to change.
    const first = await said(minutes(page));
    await minutes(page).press("Enter");
    const second = await said(minutes(page));
    expect(second.trim()).toBe(first.trim());
    expect(second).not.toBe(first);
    await minutes(page).fill("25");
    await expect(minutes(page)).not.toHaveAttribute("aria-invalid", "true");
    await minutes(page).press("Enter");
    await expect(worked(page)).toBeFocused();
    expect((await said(worked(page))).trim()).toBe("Say what you practised.");
    await worked(page).fill("Scales");
    await worked(page).press("Enter");
    await expect(minutes(page)).toHaveValue("");
    await expect(worked(page)).not.toHaveAttribute("aria-invalid", "true");
  });

  test("a chord that is not one says so under its box, without taking the cursor away", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await tab(page, "Strumming").click();
    const chord = page.getByLabel("Chord", { exact: true });
    await chord.fill("H!");
    await chord.press("Enter");
    await expect(chord).toBeFocused();
    await expect(chord).toHaveAttribute("aria-invalid", "true");
    expect(await said(chord)).toContain("is not a chord the app knows");
    await expect(page.getByRole("alert")).toHaveCount(0);
    await chord.fill("Am7");
    await expect(chord).not.toHaveAttribute("aria-invalid", "true");
    await chord.press("Enter");
    await expect(page.getByRole("img", { name: /^Am7 chord/ })).toBeVisible();
  });
});

test.describe("what is said while the page is used", () => {
  const status = (page: Page): Locator => page.locator('[data-part="status"]');

  test("a session logged, and today taken out again, are said, and the cursor stays in the log", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await expect(status(page)).toHaveAttribute("role", "status");
    await tab(page, "Log").click();
    await page.getByLabel("Minutes", { exact: true }).fill("25");
    await page.getByLabel("What you worked on", { exact: true }).fill("Scales");
    await page.getByRole("button", { name: "Log a session" }).click();
    await expect(status(page)).toHaveText("25 minutes of Scales logged.");
    await page.getByRole("button", { name: "Take today out of the log" }).click();
    await expect(status(page)).toHaveText("Today is taken out of the log.");
    await expect(page.getByLabel("Minutes", { exact: true })).toBeFocused();
  });

  test("a tempo set by hand is said while the metronome is stopped, and never while it runs", async ({ page }) => {
    await openMetronome(page);
    await page.getByRole("button", { name: "+1 bpm, faster" }).click();
    await expect(status(page)).toHaveText("Tempo 91 bpm");
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await page.getByRole("button", { name: "+1 bpm, faster" }).click();
    await page.waitForTimeout(300);
    await expect(status(page)).toHaveText("Tempo 91 bpm");
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.locator('[data-part="tempo"]')).toHaveText("92");
  });
});

test.describe("the accent grid by keyboard", () => {
  test("is one stop for Tab, takes the arrow keys, Home and End, and says that a press changes the loudness", async ({ page }) => {
    await openMetronome(page);
    const grid = page.getByRole("group", { name: "Loudness of each click" });
    await expect(grid).toBeVisible();
    await expect(grid).toHaveAccessibleDescription(/Press a click to make it louder or softer/);
    await expect(page.getByText(/Press a click to make it louder or softer/)).toBeVisible();
    const stops = grid.locator("button:not([tabindex='-1'])");
    await expect(stops).toHaveCount(1);
    const first = grid.getByRole("button").first();
    await first.focus();
    await page.keyboard.press("ArrowRight");
    await expect(grid.getByRole("button").nth(1)).toBeFocused();
    await expect(stops).toHaveCount(1);
    await page.keyboard.press("End");
    await expect(grid.getByRole("button").last()).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(grid.getByRole("button").last()).toBeFocused();
    await page.keyboard.press("Home");
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(first).toHaveAccessibleName("Beat 1: normal");
    await expect(first).toBeFocused();
  });
});

test.describe("names from a profile file", () => {
  for (const [width, height] of [
    [1180, 820],
    [390, 844],
  ] as const) {
    test(`a right-to-left name and one of 200 letters stay in their place at ${String(width)}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await scenario(page, "log-hostile");
      await tab(page, "Log").click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      const out = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-screen="practice"] *')].filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().right > window.innerWidth + 1).map((el) => `${el.tagName}.${el.className}`),
      );
      expect(out).toEqual([]);
      // The Hebrew name does not turn what follows it: its box ends before the words after it begin.
      const item = page.locator('[data-part="focus"] li').first();
      const name = await box(item.locator("bdi"));
      const rest = await box(item.locator(".practice-focus-rest"));
      expect(name.x + name.width).toBeLessThanOrEqual(rest.x + 1);
      // The note at the top wraps inside its frame.
      const note = await box(page.locator('[data-part="next-note"]'));
      const text = await box(page.locator('[data-part="next-note"] bdi'));
      expect(text.x + text.width).toBeLessThanOrEqual(note.x + note.width + 1);
      expect(text.height).toBeGreaterThan(30);
    });
  }
});

test.describe("tidy", () => {
  test("the unit of the tempo slider stays on the slider's line at 1180", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    const slider = await box(page.locator('input[type="range"]'));
    const unit = await box(page.locator(".practice-tempo-range .op-range-unit"));
    expect(Math.abs(unit.y + unit.height / 2 - (slider.y + slider.height / 2))).toBeLessThan(20);
  });

  test("the timer's choices are a full row and an even two by two, not a ragged edge", async ({ page }) => {
    await openMetronome(page);
    const options = page.getByRole("group", { name: "Stop after" }).locator(".op-choice-option");
    const boxes: Rect[] = [];
    for (let i = 0; i < 5; i++) boxes.push(await box(options.nth(i)));
    const [none, a, b, c, d] = boxes as [Rect, Rect, Rect, Rect, Rect];
    // "No timer" has the first row to itself; the four times are two and two, as wide as each other, ending where the row ends.
    expect(none.y + none.height).toBeLessThanOrEqual(a.y + 4);
    for (const r of [b, c, d]) expect(Math.abs(r.width - a.width)).toBeLessThanOrEqual(2);
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(a.x - c.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(b.x + b.width - (none.x + none.width))).toBeLessThanOrEqual(2);
  });
});

test.describe("opening Practice", () => {
  test("the tools run Exercises, Strumming, Metronome, Log, and Practice opens on Exercises", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await expect(page.getByRole("tab")).toHaveText(["Exercises", "Strumming", "Metronome", "Log"]);
    await expect(tab(page, "Exercises")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-part="exercise-name"]')).toBeVisible();
    // Going to another tool and away again does not keep the tool: Practice opens on Exercises once more.
    await tab(page, "Log").click();
    await page.goto("/#/library");
    await page.goto("/#/practice");
    await expect(tab(page, "Exercises")).toHaveAttribute("aria-selected", "true");
  });

  test("Practice this in Explore opens Exercises with the exercise ready and the focus on Start", async ({ page }) => {
    await openApp(page, { hash: "#/explore" });
    await page.getByRole("button", { name: "Practice this" }).click();
    await expect(page).toHaveURL(/#\/practice/);
    await expect(tab(page, "Exercises")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-part="exercise-name"]')).toContainText("A minor pentatonic");
    await expect(page.getByRole("button", { name: /^Start/ })).toBeFocused();
    expect(await withSession(page, (s) => s.practice.getState().startFocus)).toBe(false);
  });

  for (const type of ["chord", "arpeggio", "triads"] as const) {
    test(`a ${type} lens sent from Explore is an exercise that can be started`, async ({ page }) => {
      await openApp(page, { hash: "#/explore" });
      await withSession(page, (s, t) => s.explore.commands.setLens({ type: t, quality: "maj" }), type);
      await page.getByRole("button", { name: "Practice this" }).click();
      await expect(tab(page, "Exercises")).toHaveAttribute("aria-selected", "true");
      await expect(page.locator('[data-part="exercise-name"]')).toBeVisible();
      await expect(page.getByRole("button", { name: /^Start/ })).toBeEnabled();
      await expect(page.getByRole("button", { name: /^Start/ })).toBeFocused();
    });
  }

  test("a chord that has no exercise says so, and what to choose, with the way to Explore, and Start is held back but keeps the focus", async ({ page }) => {
    await openApp(page, { hash: "#/explore" });
    await withSession(page, (s) => s.explore.commands.setLens({ type: "chord", quality: "sus2" }));
    await page.getByRole("button", { name: "Practice this" }).click();
    const problem = page.locator('[data-part="exercise-error"]');
    await expect(problem).toContainText("Asus2");
    await expect(problem).toContainText("a scale");
    await expect(problem.getByRole("link", { name: "Choose another lens in Explore" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Start/ })).toBeFocused();
    await expect(page.getByRole("button", { name: /^Start/ })).toHaveAttribute("aria-disabled", "true");
  });
});

test.describe("the exercise on the neck", () => {
  const neck = (page: Page): Locator => page.locator('[data-screen="practice"] svg[data-neck]');
  const active = (page: Page): Locator => neck(page).locator('[data-marker][data-kind="active"]');
  // The playhead keeps its place on the page of tab, and the page goes by under it.
  const tabPage = (page: Page): Locator => page.locator('[data-screen="practice"] [data-form="full"] [data-part="page"]');
  const sent = async (page: Page, size: { width: number; height: number }): Promise<void> => {
    await page.setViewportSize(size);
    await openApp(page, { hash: "#/explore" });
    await page.getByRole("button", { name: "Practice this" }).click();
    await expect(page.locator('[data-part="exercise-name"]')).toContainText("A minor pentatonic");
  };
  const place = async (at: Locator): Promise<string> => {
    const b = await box(at);
    return [b.x, b.y, b.width, b.height].map((n) => n.toFixed(1)).join(",");
  };

  for (const size of [
    { width: 1180, height: 820 },
    { width: 1889, height: 1449 },
  ]) {
    test(`A minor pentatonic box 1 is on the neck above the tab, plays on it, and the neck holds its place and size, at ${String(size.width)} by ${String(size.height)}`, async ({ page }) => {
      await sent(page, size);
      await expect(neck(page)).toBeVisible();
      await expect(active(page)).toHaveCount(0);
      const ribbon = page.locator('[data-screen="practice"] [data-form="full"]');
      await expect(ribbon).toBeVisible();
      expect((await box(neck(page))).y + (await box(neck(page))).height).toBeLessThanOrEqual((await box(ribbon)).y + 1);
      const at = await place(neck(page));
      const tab0 = await place(ribbon);
      await page.getByRole("button", { name: "Start the exercise" }).click();
      const seen = new Set<string>();
      const heads = new Set<string>();
      for (let i = 0; i < 40; i++) {
        await page.waitForTimeout(100);
        for (const key of await active(page).evaluateAll((els) => els.map((el) => el.getAttribute("data-key") ?? ""))) seen.add(key);
        heads.add(await tabPage(page).evaluate((el) => (el as HTMLElement).style.transform));
        expect(await place(neck(page)), `neck at ${String(i)}`).toBe(at);
        expect(await place(ribbon), `tab at ${String(i)}`).toBe(tab0);
      }
      expect(seen.size).toBeGreaterThan(4);
      expect(heads.size).toBeGreaterThan(5);
      await page.getByRole("button", { name: "Stop" }).click();
      await expect(active(page)).toHaveCount(0);
      expect(await place(neck(page))).toBe(at);
    });
  }

  for (const type of ["chord", "triads"] as const) {
    test(`a ${type} lens sent from Explore plays on the neck`, async ({ page }) => {
      await openApp(page, { hash: "#/explore" });
      await withSession(page, (s, t) => s.explore.commands.setLens({ type: t, quality: "maj" }), type);
      await page.getByRole("button", { name: "Practice this" }).click();
      await expect(neck(page)).toBeVisible();
      await page.getByRole("button", { name: "Start the exercise" }).click();
      await expect(active(page).first()).toBeVisible();
      await page.getByRole("button", { name: "Stop" }).click();
    });
  }

  test("the neck plays at 60 frames a second", async ({ page }) => {
    await sent(page, { width: 1180, height: 820 });
    await withSession(page, (s) => {
      s.practice.commands.setTempo(240);
      (window as unknown as { told: number }).told = 0;
      s.practice.frame.subscribe(() => ((window as unknown as { told: number }).told += 1));
    });
    await page.getByRole("button", { name: "Start the exercise" }).click();
    await page.waitForTimeout(600);
    // Frames the page drew, and of them the ones in which the neck changed.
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
    // The neck is drawn again in nearly every one of those frames, and the session published one picture for each.
    expect(out.changed).toBeGreaterThan(out.frames * 0.9);
    expect(out.told).toBeGreaterThan(out.frames * 0.9);
    await page.getByRole("button", { name: "Stop" }).click();
  });

  test("the rest of the screen is not drawn again for every frame while the exercise plays", async ({ page }) => {
    await page.goto("/#/harness");
    await call(page, "mountLive");
    await page.getByRole("button", { name: "Start the exercise" }).click();
    await page.waitForTimeout(500);
    const pass = (await call(page, "watch", 3000)) as Pass;
    expect(pass.fps).toBeGreaterThan(55);
    // The commits are the neck and the tab, one each frame at most: not the whole screen, which would be a good deal more.
    expect(pass.commits).toBeLessThan(pass.frames * 1.2);
    expect(pass.renderMs).toBeLessThan(900);
    await page.getByRole("button", { name: "Stop" }).click();
  });

  test("the neck keeps the shape of a fretboard and scrolls sideways when the window is too narrow for its frets", async ({ page }) => {
    for (const size of [
      { width: 1889, height: 1449 },
      { width: 390, height: 844 },
      { width: 844, height: 390 },
    ]) {
      await sent(page, size);
      const b = await box(neck(page));
      const length = b.width;
      expect(b.height, `${String(size.width)}`).toBeGreaterThanOrEqual(150);
      expect(length / b.height, `${String(size.width)}`).toBeLessThanOrEqual(5);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${String(size.width)}`).toBeLessThanOrEqual(0);
    }
  });
});

test.describe("choices", () => {
  type Spot = { x: number; y: number; right: number; bottom: number };
  const spots = async (page: Page, group: string): Promise<Spot[]> => {
    const options = page.getByRole("group", { name: group, exact: true }).locator(".op-choice-option");
    const n = await options.count();
    const out: Spot[] = [];
    for (let i = 0; i < n; i++) {
      const b = await box(options.nth(i));
      out.push({ x: b.x, y: b.y, right: b.x + b.width, bottom: b.y + b.height });
    }
    return out;
  };
  const rows = (all: Spot[]): Spot[][] => {
    const found: Spot[][] = [];
    for (const s of all) {
      const row = found.find((r) => Math.abs((r[0] as Spot).y - s.y) <= 2);
      if (row === undefined) found.push([s]);
      else row.push(s);
    }
    return found;
  };

  test("every option stands apart as a button of its own, with a gap to the next, in every choice of the kit", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await tab(page, "Exercises").click();
    for (const group of ["Direction", "Rhythm", "Picking"]) {
      for (const row of rows(await spots(page, group))) {
        row.slice(1).forEach((s, i) => expect(s.x - (row[i] as Spot).right, `${group}: the gap between two options`).toBeGreaterThanOrEqual(4));
      }
    }
    await tab(page, "Metronome").click();
    for (const row of rows(await spots(page, "Stop after"))) {
      row.slice(1).forEach((s, i) => expect(s.x - (row[i] as Spot).right, "Stop after: the gap between two options").toBeGreaterThanOrEqual(4));
    }
  });

  test("a choice that wraps fills its width in every row: the second row is as wide as the first", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await tab(page, "Exercises").click();
    const found = rows(await spots(page, "Rhythm"));
    expect(found.length).toBeGreaterThanOrEqual(2);
    const first = found[0] as Spot[];
    const left = (first[0] as Spot).x;
    const right = (first.at(-1) as Spot).right;
    for (const row of found) {
      expect(Math.abs((row[0] as Spot).x - left)).toBeLessThanOrEqual(1);
      expect(Math.abs((row.at(-1) as Spot).right - right)).toBeLessThanOrEqual(1);
    }
  });

  test("a choice of two is two buttons that stay as wide as their words", async ({ page }) => {
    await openApp(page, { hash: "#/practice" });
    await tab(page, "Exercises").click();
    const picking = await spots(page, "Picking");
    expect(picking).toHaveLength(2);
    const [a, b] = picking as [Spot, Spot];
    expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(1);
    expect(b.right - a.x).toBeLessThan(400);
  });
});

test.describe("the real metronome", () => {
  test("shows the click as a change of ink on the beat, the bar and the time, and stops", async ({ page }) => {
    await openMetronome(page);
    await withSession(page, (s) => s.practice.commands.setTempo(240));
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await expect(page.locator('[data-part="accent-grid"] [data-current]')).toHaveCount(1, { timeout: 4000 });
    const seen = new Set<string>();
    for (let i = 0; i < 30; i++) {
      seen.add(await page.locator('[data-part="accent-grid"] [data-current]').evaluate((el) => el.getAttribute("aria-label") ?? ""));
      await page.waitForTimeout(60);
    }
    expect(seen.size).toBeGreaterThanOrEqual(3);
    await expect(page.locator('[data-part="readout"]')).toContainText(/Bar [2-9]/, { timeout: 4000 });
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    await expect(page.locator('[data-part="accent-grid"] [data-current]')).toHaveCount(0);
  });

  test("the current click is not told by colour alone", async ({ page }) => {
    await openMetronome(page);
    await page.getByRole("button", { name: "Start" }).click();
    const now = page.locator('[data-part="accent-grid"] [data-current]');
    await expect(now).toHaveCount(1, { timeout: 4000 });
    const [here, other] = await page.evaluate(() => {
      const grid = document.querySelector('[data-part="accent-grid"]');
      const on = grid?.querySelector("[data-current]") ?? null;
      const off = [...(grid?.querySelectorAll("button:not([data-current])") ?? [])][0] ?? null;
      const style = (el: Element | null): { background: string; border: string; outline: string } => {
        const c = el === null ? null : getComputedStyle(el);
        return { background: c?.backgroundColor ?? "", border: c?.borderBottomWidth ?? "", outline: c?.outlineWidth ?? "" };
      };
      return [style(on), style(off)];
    });
    expect(here.background).not.toBe(other.background);
    expect(here.border).not.toBe(other.border);
  });

  test("holds 60 frames a second, and the page is not drawn again every frame", async ({ page }) => {
    await page.goto("/#/harness");
    await call(page, "mountLive", "metronome");
    await withSession(page, (s) => {
      s.practice.commands.setTempo(240);
      s.practice.commands.setSubdivision(4);
      s.practice.commands.start("metronome");
    });
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await page.waitForTimeout(500);
    const pass = (await call(page, "watch", 3000)) as Pass;
    // 240 beats a minute with four clicks a beat is sixteen clicks a second: 48 in the window, 3 seconds on the clock.
    expect(pass.fps).toBeGreaterThan(58);
    expect(pass.longest).toBeLessThan(50);
    expect(pass.commits).toBeLessThanOrEqual(48 + 3 + 6);
    expect(pass.commits).toBeLessThan(pass.frames / 2);
    // A commit that draws only the cells that changed costs about a millisecond.
    expect(pass.renderMs).toBeLessThan(150);
    await withSession(page, (s) => s.practice.commands.stop());
  });

  test("a stopped metronome draws nothing at all", async ({ page }) => {
    await page.goto("/#/harness");
    await call(page, "mountLive", "metronome");
    await page.waitForTimeout(300);
    const pass = (await call(page, "watch", 1500)) as Pass;
    expect(pass.commits).toBe(0);
  });
});
