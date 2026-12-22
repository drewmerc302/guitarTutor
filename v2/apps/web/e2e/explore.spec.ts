import { expect, test, type Locator, type Page } from "@playwright/test";
import type { MountOptions } from "../test/explore/support/mount";
import type { NeckVM } from "@gt/contracts";
import { neckBox } from "../src/neck/layout";
import { openApp, withSession } from "./support/app";

/**
 * Explore (WP-53) in a real browser: its regions at stand size, the keyboard
 * grid of the neck, every lens, the overlay, the chord designer, and the
 * states that are hard to reach. Pictures are of the screen's own element, not
 * of the page: the shell is somebody else's.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const NECK = 'svg[data-neck="overprint"]';

/** Opens Explore on the real session, with the commands to hear written down. */
async function open(page: Page): Promise<void> {
  await openApp(page, { hash: "#/explore" });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await withSession(page, (s) => {
    const heard: unknown[][] = [];
    (window as unknown as { __heard: unknown[][] }).__heard = heard;
    const commands = s.explore.commands as unknown as Record<string, (...args: unknown[]) => unknown>;
    for (const name of ["auditionNote", "auditionLens", "sendToPractice", "saveLens"]) {
      const original = commands[name] as (...args: unknown[]) => unknown;
      commands[name] = (...args: unknown[]) => {
        heard.push([name, ...args]);
        return original(...args);
      };
    }
    // The screen reads its commands when it draws: draw it once more, with the spies in.
    s.explore.commands.setLens(s.explore.getState().choice);
  });
}

const heard = (page: Page): Promise<unknown[][]> => page.evaluate(() => (window as unknown as { __heard: unknown[][] }).__heard);

/** Draws the screen on a fake session; the dev server may reload the page once while it finds dependencies, so retry then. */
async function mount(page: Page, options: MountOptions = {}): Promise<void> {
  const expression = `import("/test/explore/support/mount.tsx").then((m) => m.mountExplore(${JSON.stringify(options)}))`;
  for (let attempt = 1; ; attempt++) {
    try {
      await page.goto("/#/harness");
      await page.evaluate(expression);
      return;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
    }
  }
}

const screen = (page: Page): Locator => page.locator(".explore");
const cell = (page: Page, string: number, fret: number): Locator => page.locator(`[role="gridcell"][data-cell="${string}:${fret}"]`);
const focused = (page: Page): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute("data-cell") ?? null);

/** Tabs from the top of the page until a cell of the grid has the focus. */
async function tabToNeck(page: Page): Promise<void> {
  await page.locator("body").click({ position: { x: 2, y: 2 } });
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Tab");
    if ((await focused(page)) !== null) return;
  }
  throw new Error("the neck never took the focus");
}

/** The board of the neck as drawn: how many times longer than high, how long a fret is on average against the strings' spacing, how far apart its strings are, and the frets in view. */
async function shapeOfNeck(page: Page): Promise<{ ratio: number; perFret: number; spacing: number; frets: number; lo: number; hi: number }> {
  const neck = await withSession(page, (s) => s.explore.getState().neck);
  const box = await page.locator(NECK).boundingBox();
  if (box === null) throw new Error("no neck");
  const board = neckBox(neck as NeckVM, { width: box.width, height: box.height });
  const horizontal = neck.orientation === "horizontal";
  return {
    // The whole length of the drawing, open column included (04 section 3, "or the edge of the drawing"), over the outer edges of the strings.
    ratio: horizontal ? box.width / board.h : box.height / board.w,
    spacing: (horizontal ? board.h : board.w) / neck.strings,
    // The frets drawn, from the nut or the wire before the first fret in view, and the two ends of the drawing as a fret each (04 section 3, "Shape").
    perFret: (horizontal ? box.width : box.height) / (neck.frets.hiFret - neck.frets.loFret + (neck.nut === null ? 1 : 0) + 2) / ((horizontal ? board.h : board.w) / neck.strings),
    frets: neck.frets.hiFret - neck.frets.loFret,
    lo: neck.frets.loFret,
    hi: neck.frets.hiFret,
  };
}

/** Each fret at least twice as long as the strings are apart, and a short stretch at least 4 to 1, unless that would bring the strings closer than a marker needs (46 pixels): then the marker wins. */
async function expectFretboardShape(page: Page): Promise<void> {
  const shape = await shapeOfNeck(page);
  expect((shape.ratio >= 4 - 0.02 && shape.perFret >= 2 - 0.02) || shape.spacing <= 46.5, JSON.stringify(shape)).toBe(true);
  expect(shape.spacing).toBeGreaterThanOrEqual(46 - 0.5);
}

test.describe("at stand size", () => {
  test("has every region of the screen, and the neck keeps the shape of a fretboard", async ({ page }) => {
    await open(page);
    // 04 section 1: the share of the window gives way to the shape; the neck is no longer 55% of 820 here.
    await expectFretboardShape(page);
    await expect(page.getByRole("heading", { level: 1, name: "Explore" })).toBeAttached();
    for (const lens of ["Scale", "Chord", "Arpeggio", "Triads", "Intervals"]) await expect(page.getByRole("radio", { name: lens, exact: true })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Scale" })).toHaveValue("minor-pentatonic");
    await expect(page.getByRole("button", { name: "Next position" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText("A minor pentatonic, box 1 (E shape)");
    await expect(page.getByRole("group", { name: "Degrees shown" }).getByRole("button", { pressed: true })).toHaveText(["1", "b3", "4", "5", "b7"]);
    for (const name of ["Hear it", "Practice this", "Save this view", "Copy link"]) await expect(page.getByRole("button", { name })).toBeVisible();
    await expect(screen(page)).toHaveScreenshot("explore-scale.png", SNAPSHOT);
  });

  test("fits across the window, and the neck and the stepper are in view without scrolling", async ({ page }) => {
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    // The shell's bar takes the top of the window, so the lens in words is a little below the fold; the neck and the stepper are not.
    const bottom = async (locator: Locator): Promise<number> => ((await locator.boundingBox())?.y ?? 0) + ((await locator.boundingBox())?.height ?? 0);
    expect(await bottom(page.locator(NECK))).toBeLessThanOrEqual(820);
    expect(await bottom(page.getByRole("button", { name: "Next position" }))).toBeLessThanOrEqual(820);
  });

  test("steps through the boxes, and changes the system", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Next position" }).click();
    await expect(page.getByText("2 of 5")).toBeVisible();
    await page.getByRole("button", { name: "Previous position" }).click();
    await page.getByRole("button", { name: "Previous position" }).click();
    await expect(page.getByText("5 of 5")).toBeVisible();
    // Three systems are a row of choices (UX-01a rule 4).
    await page.getByRole("group", { name: "Positions" }).getByRole("radio", { name: "Whole neck" }).check();
    await expect(page.getByRole("group", { name: "Positions" }).getByRole("radio", { name: "Whole neck" })).toBeChecked();
    await expect(page.getByRole("button", { name: "Next position" })).toHaveCount(0);
    await expect(page.locator(NECK)).toHaveAttribute("aria-label", /open strings and frets 1 to 24/);
    // Twenty-four frets are wider than the screen: the neck scrolls across, and says so.
    await expect(page.getByText("Scroll across for the rest of the neck.")).toBeVisible();
  });
});

test.describe("the neck as a keyboard grid", () => {
  test("is one tab stop, and the arrows move by string and by fret", async ({ page }) => {
    await open(page);
    await tabToNeck(page);
    const start = (await focused(page)) as string;
    const [string, fret] = start.split(":").map(Number) as [number, number];
    await page.keyboard.press("ArrowRight");
    expect(await focused(page)).toBe(`${string}:${fret + 1}`);
    await page.keyboard.press("ArrowLeft");
    expect(await focused(page)).toBe(start);
    // Down is toward string 6; the start may already be on it.
    const [there, back] = string < 6 ? (["ArrowDown", "ArrowUp"] as const) : (["ArrowUp", "ArrowDown"] as const);
    await page.keyboard.press(there);
    expect(await focused(page)).toBe(`${string + (string < 6 ? 1 : -1)}:${fret}`);
    await page.keyboard.press(back);
    expect(await focused(page)).toBe(start);
    // One tab stop: the next Tab leaves the neck.
    await page.keyboard.press("Tab");
    expect(await focused(page)).toBeNull();
    // And Shift+Tab comes back to where it was.
    await page.keyboard.press("Shift+Tab");
    expect(await focused(page)).toBe(start);
  });

  test("goes to the ends of the string with Home and End, and a key past the end slides the frets", async ({ page }) => {
    await open(page);
    await tabToNeck(page);
    const [string] = ((await focused(page)) as string).split(":").map(Number) as [number];
    const reach = (): Promise<{ lo: number; hi: number }> =>
      page.evaluate(() => {
        const frets = [...document.querySelectorAll('[role="gridcell"]')].map((c) => Number((c.getAttribute("data-cell") ?? "0:0").split(":")[1]));
        return { lo: Math.min(...frets), hi: Math.max(...frets) };
      });
    const { lo, hi } = await reach();
    await page.keyboard.press("End");
    expect(await focused(page)).toBe(`${string}:${hi}`);
    // Past the last fret in view the frets slide one along, and the keyboard goes on to the fret that came into view.
    await page.keyboard.press("ArrowRight");
    expect(await focused(page)).toBe(`${string}:${hi + 1}`);
    expect(await reach()).toEqual({ lo: lo + 1, hi: hi + 1 });
    await page.keyboard.press("Home");
    expect(await focused(page)).toBe(`${string}:${lo + 1}`);
    await page.keyboard.press("ArrowLeft");
    expect(await focused(page)).toBe(`${string}:${lo}`);
    expect(await reach()).toEqual({ lo, hi });
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowUp");
    expect(await focused(page)).toBe(`1:${lo}`);
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowDown");
    expect(await focused(page)).toBe(`6:${lo}`);
  });

  test("plays the note with Enter or Space, and marks the focused one", async ({ page }) => {
    await open(page);
    await tabToNeck(page);
    await expect(page.locator('[data-part="focus"]')).toHaveCount(1);
    const at = ((await focused(page)) as string).split(":").map(Number);
    await page.keyboard.press("Enter");
    await page.keyboard.press(" ");
    const calls = (await heard(page)).filter((c) => c[0] === "auditionNote");
    expect(calls).toEqual([
      ["auditionNote", ...at],
      ["auditionNote", ...at],
    ]);
    await page.keyboard.press("Tab");
    await expect(page.locator('[data-part="focus"]')).toHaveCount(0);
  });

  test("is rows of strings, every position named", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("grid")).toHaveCount(1);
    await expect(page.getByRole("row")).toHaveCount(6);
    await expect(page.getByRole("row", { name: "String 3" })).toHaveCount(1);
    const names = await page.getByRole("gridcell").evaluateAll((cells) => cells.map((c) => c.getAttribute("aria-label") ?? ""));
    expect(names.length).toBeGreaterThan(30);
    expect(names.every((n) => /string \d/i.test(n))).toBe(true);
    // A note of the lens is named in full, an empty position by its place.
    expect(names.some((n) => /fourth of A minor|root|fifth of A minor/i.test(n))).toBe(true);
    expect(names.some((n) => /^String \d, (open|fret \d+)$/.test(n))).toBe(true);
    // The markers are drawn but not read a second time.
    await expect(page.getByRole("img")).toHaveCount(await page.locator('svg[data-neck] [role="img"]:not([aria-hidden] *)').count());
  });

  test("plays a note that is clicked or tapped", async ({ page }) => {
    await open(page);
    await cell(page, 3, 7).click();
    expect((await heard(page)).filter((c) => c[0] === "auditionNote")).toEqual([["auditionNote", 3, 7]]);
  });
});

test.describe("the lenses", () => {
  test("a chord: root, voicings from one to the last, and the diagram", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(/chord/);
    const count = await withSession(page, (s) => s.explore.getState().voicings.length);
    await expect(page.getByText(`1 of ${count}`).first()).toBeVisible();
    // The list has two ends: Previous is off at the first, as Next is at the last.
    await expect(page.getByRole("button", { name: "Previous voicing" })).toHaveAttribute("aria-disabled", "true");
    await page.getByRole("button", { name: "Next voicing" }).click();
    await expect(page.getByText(`2 of ${count}`).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Previous voicing" })).not.toHaveAttribute("aria-disabled", "true");
    for (let i = 2; i < count; i++) await page.getByRole("button", { name: "Next voicing" }).click();
    await expect(page.getByText(`${count} of ${count}`).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Next voicing" })).toHaveAttribute("aria-disabled", "true");
    await page.getByRole("button", { name: "Next voicing" }).click({ force: true });
    await expect(page.getByText(`${count} of ${count}`).first()).toBeVisible();
    for (let i = 1; i < count; i++) await page.getByRole("button", { name: "Previous voicing" }).click();
    await page.getByRole("combobox", { name: "Chord type" }).selectOption({ label: "m7" });
    await expect(page.getByRole("heading", { level: 2 })).toHaveText(/m7/);
    await expect(screen(page)).toHaveScreenshot("explore-chord.png", SNAPSHOT);
  });

  test("picks a root on the circle of fifths, from the dial or the list", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await page.getByRole("button", { name: /^Root: / }).click();
    const sheet = page.getByRole("dialog", { name: "Root" });
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveScreenshot("explore-dial.png", SNAPSHOT);
    const dial = sheet.getByRole("radiogroup", { name: "Root" });
    const order = await dial.getByRole("radio").evaluateAll((radios) => radios.map((r) => r.getAttribute("value")));
    expect(order).toHaveLength(12);
    // The key's own note on top, then up a fifth at a time.
    expect(order.slice(0, 3)).toEqual(["A", "E", "B"]);
    await dial.getByRole("radio", { name: "E", exact: true }).click();
    expect(await withSession(page, (s) => s.explore.getState().title)).toMatch(/^E/);
    // With the keyboard, round the dial.
    await dial.getByRole("radio", { name: "E", exact: true }).focus();
    await page.keyboard.press("ArrowRight");
    expect(await withSession(page, (s) => s.explore.getState().title)).toMatch(/^B/);
    // The list does the same.
    await sheet.getByRole("combobox", { name: /list/i }).selectOption({ label: "D" });
    expect(await withSession(page, (s) => s.explore.getState().title)).toMatch(/^D/);
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
  });

  test("an arpeggio steps through its shapes", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Arpeggio", exact: true }).click();
    await expect(page.getByText("1 of 5")).toBeVisible();
    await page.getByRole("button", { name: "Next position" }).click();
    await expect(page.getByText("2 of 5")).toBeVisible();
  });

  test("triads: a string set, and the compare switch that changes what the colours mean", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Triads", exact: true }).click();
    const key = page.getByLabel("What the markers mean");
    await expect(key).toContainText("First inversion");
    await page.getByRole("group", { name: "String set" }).getByRole("radio", { name: "strings 2 to 4" }).check();
    expect(await withSession(page, (s) => [...new Set(s.explore.getState().markers.map((m) => m.string))].sort())).toEqual([2, 3, 4]);
    await page.getByRole("checkbox", { name: "Compare inversions" }).uncheck();
    await expect(key).toContainText("Chord tone");
    await expect(key).not.toContainText("First inversion");
  });

  test("intervals: chips and a typed filter, with a clear message for a wrong entry", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Intervals", exact: true }).click();
    const filter = page.getByRole("textbox", { name: "Type the intervals" });
    await filter.fill("b3, 5, root");
    await filter.press("Enter");
    await expect(page.getByRole("button", { name: "b3", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "2", exact: true })).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("button", { name: "7", exact: true }).click();
    await expect(page.getByRole("button", { name: "7", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(filter).toHaveValue(/7/);
    await filter.fill("b3, h9");
    await filter.press("Enter");
    await expect(screen(page).locator(".op-field-error")).toHaveText('"h9" is not an interval. Write them like b3, 5, root.');
    await expect(filter).toHaveAttribute("aria-invalid", "true");
    // Said once, by the field.
    await expect(page.getByText('"h9" is not an interval')).toHaveCount(1);
    // What was shown stays.
    await expect(page.getByRole("button", { name: "b3", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Practice this" })).toHaveCount(0);
  });
});

test.describe("overlay", () => {
  test("lays a chord over a scale in two inks and green where they meet, and takes it away", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Add overlay" }).click();
    const sheet = page.getByRole("dialog", { name: "Overlay" });
    await sheet.getByRole("combobox", { name: "Chord type" }).selectOption({ label: "m7" });
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(page.getByLabel("What the markers mean")).toContainText("Both");
    const inks = await page.locator(`${NECK} [data-part="disc"]`).evaluateAll((discs) => [...new Set(discs.map((d) => d.getAttribute("fill")?.toLowerCase()))].sort());
    expect(inks).toContain("#228d00");
    expect(inks.length).toBeGreaterThanOrEqual(2);
    await expect(screen(page)).toHaveScreenshot("explore-overlay.png", SNAPSHOT);
    await page.getByRole("button", { name: "Remove overlay" }).click();
    await expect(page.getByRole("button", { name: "Add overlay" })).toBeVisible();
    expect(await withSession(page, (s) => s.explore.getState().overlay)).toBeNull();
  });

  test("changes the overlay from a scale to a chord, one at most", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Add overlay" }).click();
    const sheet = page.getByRole("dialog", { name: "Overlay" });
    await sheet.getByRole("combobox", { name: "Scale" }).selectOption({ label: "Dorian" });
    expect(await withSession(page, (s) => s.explore.getState().overlay?.choice)).toEqual({ type: "scale", scale: "dorian" });
    await sheet.getByRole("combobox", { name: "Chord type" }).selectOption({ label: "m7" });
    expect(await withSession(page, (s) => s.explore.getState().overlay?.choice.type)).toBe("chord");
    await expect(sheet.getByRole("combobox", { name: "Scale" })).toHaveValue("");
  });
});

test.describe("overlay at half size", () => {
  test.use({ deviceScaleFactor: 0.5 });

  test("every label can still be read: nothing is printed across one", async ({ page }) => {
    await open(page);
    await withSession(page, (s) => {
      s.explore.commands.setOverlay({ type: "chord", root: { letter: "A", accidental: 0 }, quality: "m7" });
    });
    await expect(page.getByLabel("What the markers mean")).toContainText("Both");
    // No disc is printed in a pattern, and no ring lies inside a disc.
    expect(await page.locator(`${NECK} circle[fill^="url("]`).count()).toBe(0);
    await expect(page.locator(NECK)).toHaveScreenshot("explore-overlay-half.png", SNAPSHOT);
  });
});

test.describe("the chord designer", () => {
  test("names what was built from the notes tapped, and clears it", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await page.getByRole("checkbox", { name: "Build a chord" }).check();
    await expect(page.getByText("Tap notes on the neck")).toBeVisible();
    // An open C: x32010.
    for (const [string, fret] of [[5, 3], [4, 2], [3, 0], [2, 1], [1, 0]] as const) await cell(page, string, fret).click();
    await expect(page.getByRole("heading", { level: 3, name: "C" })).toBeVisible();
    await expect(page.locator('[data-chord]')).toHaveCount(1);
    await expect(page.locator('[data-part="picked"]')).toHaveCount(5);
    await expect(screen(page)).toHaveScreenshot("explore-designer.png", SNAPSHOT);
    // Tapping a note again takes it away.
    await cell(page, 3, 0).click();
    await expect(page.locator('[data-part="picked"]')).toHaveCount(4);
    await page.getByRole("button", { name: "Clear notes" }).click();
    await expect(page.locator('[data-part="picked"]')).toHaveCount(0);
    await expect(page.getByText("Tap notes on the neck")).toBeVisible();
  });

  test("builds from the keyboard too", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await page.getByRole("checkbox", { name: "Build a chord" }).check();
    await tabToNeck(page);
    await page.keyboard.press("Enter");
    await expect(page.locator('[data-part="picked"]')).toHaveCount(1);
    await expect(page.getByText("Add another note")).toBeVisible();
  });
});

test.describe("the position outline, and moving along the neck", () => {
  const loFret = (page: Page): Promise<number> => withSession(page, (s) => s.explore.getState().neck.frets.loFret);

  test("draws the outline of the position behind the markers", async ({ page }) => {
    await open(page);
    const polygons = page.locator(`${NECK} [data-part="position-outline"]`);
    await expect(polygons).toHaveCount(1);
    const order = await page.locator(NECK).evaluate((svg) => {
      const all = [...svg.querySelectorAll("*")];
      const outline = all.findIndex((e) => e.getAttribute("data-part") === "position-outline");
      const marker = all.findIndex((e) => e.hasAttribute("data-marker"));
      return { outline, marker };
    });
    expect(order.outline).toBeGreaterThan(-1);
    expect(order.outline).toBeLessThan(order.marker);
    await page.getByRole("group", { name: "Positions" }).getByRole("radio", { name: "Whole neck" }).check();
    await expect(polygons).toHaveCount(0);
  });

  test("moves the frets in view by whole frets when the neck is dragged, and a tap still plays", async ({ page }) => {
    await open(page);
    const before = await loFret(page);
    const area = (await page.locator(NECK).boundingBox()) as { x: number; y: number; width: number; height: number };
    const y = area.y + area.height / 2;
    // Dragging the neck to the right pulls the lower frets into view; over a note or not, it is a drag and not a tap.
    await page.mouse.move(area.x + 120, y);
    await page.mouse.down();
    await page.mouse.move(area.x + 220, y, { steps: 8 });
    await page.mouse.move(area.x + 320, y, { steps: 8 });
    await page.mouse.up();
    const after = await loFret(page);
    expect(after).toBeLessThan(before);
    expect(Number.isInteger(after)).toBe(true);
    expect((await heard(page)).filter((c) => c[0] === "auditionNote")).toEqual([]);
    // A tap on a note is still a tap.
    await cell(page, 3, after + 2).click();
    expect((await heard(page)).filter((c) => c[0] === "auditionNote")).toHaveLength(1);
  });

  test("drags the fret numbers too, and the other way", async ({ page }) => {
    await open(page);
    const before = await loFret(page);
    const area = (await page.locator(NECK).boundingBox()) as { x: number; y: number; width: number; height: number };
    // The numbers stand under the strings.
    const y = area.y + area.height - 12;
    await page.mouse.move(area.x + 400, y);
    await page.mouse.down();
    await page.mouse.move(area.x + 300, y, { steps: 8 });
    await page.mouse.move(area.x + 200, y, { steps: 8 });
    await page.mouse.up();
    expect(await loFret(page)).toBeGreaterThan(before);
  });

  test("has buttons for it, off where the neck ends", async ({ page }) => {
    await open(page);
    const lower = page.getByRole("button", { name: "Lower frets" });
    const higher = page.getByRole("button", { name: "Higher frets" });
    const start = await loFret(page);
    await higher.click();
    expect(await loFret(page)).toBe(start + 3);
    await lower.click();
    await lower.click();
    expect(await loFret(page)).toBe(Math.max(0, start - 3));
    await withSession(page, (s) => s.explore.commands.dragViewport(0));
    await expect(lower).toHaveAttribute("aria-disabled", "true");
    await expect(higher).not.toHaveAttribute("aria-disabled", "true");
    for (const target of [44, 44]) await withSession(page, (s, to) => s.explore.commands.dragViewport(to), target);
    await expect(higher).toHaveAttribute("aria-disabled", "true");
  });
});

test.describe("hiding a degree", () => {
  const degrees = (page: Page): Locator => page.getByRole("group", { name: "Degrees shown" });

  test("is a switch for each degree of the formula, 44 pixels, off and struck through, with a way back", async ({ page }) => {
    await open(page);
    const n = await withSession(page, (s) => s.explore.getState().markers.length);
    const b3 = degrees(page).getByRole("button", { name: /^b3/ });
    const box = (await b3.boundingBox()) as { width: number; height: number };
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const all0 = page.getByRole("button", { name: "Show every degree" });
    await expect(all0).toHaveAttribute("aria-disabled", "true");
    await b3.click();
    await expect(b3).toHaveAttribute("aria-pressed", "false");
    expect(await b3.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("line-through");
    expect(await withSession(page, (s) => s.explore.getState().markers.length)).toBeLessThan(n);
    await expect(all0).not.toHaveAttribute("aria-disabled", "true");
    await expect(screen(page)).toHaveScreenshot("explore-degree-off.png", SNAPSHOT);
    await all0.click();
    await expect(b3).toHaveAttribute("aria-pressed", "true");
    expect(await withSession(page, (s) => s.explore.getState().markers.length)).toBe(n);
  });
});

test.describe("what the screen says aloud, through one region", () => {
  const region = (page: Page): Locator => screen(page).getByRole("status");
  /** Starts writing down every change of the region's words. */
  const watch = (page: Page): Promise<void> =>
    region(page).evaluate((el) => {
      const seen: string[] = [];
      (window as unknown as { __said: string[] }).__said = seen;
      new MutationObserver(() => seen.push(el.textContent ?? "")).observe(el, { childList: true, characterData: true, subtree: true });
    });
  const said = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  const toasts = (page: Page): Promise<string> => page.evaluate(() => [...document.querySelectorAll(".op-toast")].map((t) => t.textContent ?? "").join(""));

  async function chordBuilder(page: Page): Promise<void> {
    await open(page);
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await page.getByRole("checkbox", { name: "Build a chord" }).check();
  }

  test("the chord builder says its result once after a burst of taps, and not its heading twice", async ({ page }) => {
    await chordBuilder(page);
    await expect(region(page)).toHaveText("Tap notes on the neck. One note on each string");
    await watch(page);
    // An open C: x32010, in one quick burst.
    for (const [string, fret] of [[5, 3], [4, 2], [3, 0], [2, 1], [1, 0]] as const) await cell(page, string, fret).click();
    await expect(region(page)).toHaveText("C");
    expect(await said(page)).toEqual(["C"]);
    // The heading is outside the region, and the shell says nothing of it.
    expect(await region(page).locator("h3").count()).toBe(0);
    await expect(page.getByRole("heading", { level: 3, name: "C" })).toBeVisible();
    expect(await toasts(page)).toBe("");
    // Two notes are a start; three that make nothing are said too.
    await page.getByRole("button", { name: "Clear notes" }).click();
    for (const [string, fret] of [[1, 1], [2, 2]] as const) await cell(page, string, fret).click();
    await expect(region(page)).toHaveText("Add another note");
    await cell(page, 3, 0).click();
    await expect(region(page)).toHaveText(/^No chord matches/);
  });

  test("a note put down says so, and pressing it again takes it away", async ({ page }) => {
    await chordBuilder(page);
    const c = cell(page, 3, 2);
    await expect(c).toHaveAttribute("aria-selected", "false");
    await c.click();
    await expect(c).toHaveAttribute("aria-selected", "true");
    expect(await c.getAttribute("aria-label")).not.toMatch(/picked|selected/i);
    await expect(page.getByRole("grid")).toHaveAttribute("aria-label", /again/i);
    await c.click();
    await expect(c).toHaveAttribute("aria-selected", "false");
    // Other modes are as they were.
    await page.getByRole("checkbox", { name: "Build a chord" }).uncheck();
    await expect(cell(page, 3, 2)).not.toHaveAttribute("aria-selected", /.*/);
  });

  test("the overlay gives the focus back to a button, never to the page", async ({ page }) => {
    await open(page);
    const add = page.getByRole("button", { name: "Add overlay" });
    await add.click();
    const sheet = page.getByRole("dialog", { name: "Overlay" });
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(add).toBeFocused();
    await add.click();
    await sheet.getByRole("combobox", { name: "Chord type" }).selectOption({ label: "m7" });
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("button", { name: "Change overlay" })).toBeFocused();
    await page.getByRole("button", { name: "Change overlay" }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Change overlay" })).toBeFocused();
    await page.getByRole("button", { name: "Remove overlay" }).click();
    await expect(page.getByRole("button", { name: "Add overlay" })).toBeFocused();
  });

  test("Previous and Next say the new place and name once, not the whole strip", async ({ page }) => {
    await open(page);
    await watch(page);
    await page.getByRole("button", { name: "Next position" }).click();
    await expect(region(page)).toHaveText("Box 2, 2 of 5");
    expect(await said(page)).toEqual(["Box 2, 2 of 5"]);
    expect(await toasts(page)).toBe("");
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await page.getByRole("button", { name: "Next voicing" }).click();
    await expect(region(page)).toHaveText(/^\S+, 2 of \d+$/);
  });

  test("Lower and Higher say the frets in view, and which end they ran into; a key past the edge does not say the range twice", async ({ page }) => {
    await open(page);
    const frets = (): Promise<{ lo: number; hi: number }> => withSession(page, (s) => ({ lo: s.explore.getState().neck.frets.loFret, hi: s.explore.getState().neck.frets.hiFret }));
    await page.getByRole("button", { name: "Higher frets" }).click();
    const a = await frets();
    await expect(region(page)).toHaveText(`Frets ${a.lo} to ${a.hi}`);
    await withSession(page, (s) => s.explore.commands.dragViewport(0));
    await watch(page);
    await page.getByRole("button", { name: "Lower frets" }).click({ force: true });
    await expect(region(page)).toHaveText("Open strings");
    await withSession(page, (s) => s.explore.commands.dragViewport(40));
    await page.getByRole("button", { name: "Higher frets" }).click({ force: true });
    await expect(region(page)).toHaveText("Last fret");
    // A key that moves the window lands on a cell whose name has the fret: the range is not said as well.
    await withSession(page, (s) => s.explore.commands.dragViewport(5));
    await page.waitForTimeout(700);
    const before = (await said(page)).length;
    await tabToNeck(page);
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(700);
    expect((await said(page)).length).toBe(before);
    expect(await toasts(page)).toBe("");
  });

  test("hiding degrees says how many are shown, and says it where it is seen when none are", async ({ page }) => {
    await open(page);
    const degrees = page.getByRole("group", { name: "Degrees shown" });
    await degrees.getByRole("button", { name: /^b3/ }).click();
    await expect(region(page)).toHaveText("4 of 5 degrees shown");
    for (const name of [/^1,/, /^4/, /^5/, /^b7/]) await degrees.getByRole("button", { name }).click();
    await expect(region(page)).toHaveText("No degrees shown");
    await expect(region(page)).toBeVisible();
    // It stays while the neck is empty.
    await page.waitForTimeout(7000);
    await expect(region(page)).toHaveText("No degrees shown");
    await page.getByRole("button", { name: "Show every degree" }).click();
    await expect(region(page)).toHaveText("All 5 degrees shown");
    expect(await toasts(page)).toBe("");
  });
});

test.describe("the root of the second pattern", () => {
  test("has the double ring in ink, as the notes of that pattern do, and not only a thin yellow edge", async ({ page }) => {
    // The engine never gives a root to the second pattern alone, but the neck has to draw one when it does.
    await mount(page, {
      steps: [["setLens", { type: "scale", scale: "minor-pentatonic" }], ["setOverlay", { type: "chord", root: { letter: "A", accidental: 0 }, quality: "m7" }]],
      rootsInSecond: true,
    });
    await expect(page.getByLabel("What the markers mean")).toBeVisible();
    const roots = page.locator(`${NECK} [data-marker][data-color-key="role:root"]:not([data-tier="dimmed"])`);
    const rings = await roots.evaluateAll((markers) =>
      markers.map((m) => ({ ring: m.querySelector("[data-part=ring]")?.getAttribute("stroke")?.toLowerCase() ?? null, edge: m.querySelector("[data-part=disc]")?.getAttribute("stroke")?.toLowerCase() ?? null })),
    );
    expect(rings.length).toBeGreaterThan(0);
    for (const r of rings) {
      expect(r.edge).toBe("#ffd800");
      expect(r.ring).toBe("#121212");
    }
    await expect(page.locator(NECK)).toHaveScreenshot("explore-overlay-root-b.png", SNAPSHOT);
  });
});

test.describe("hearing, practising, saving, sharing", () => {
  test("Hear it plays the lens", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Hear it" }).click();
    expect((await heard(page)).map((c) => c[0])).toEqual(["auditionLens"]);
  });

  test("Practice this goes to Practice with the lens", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Practice this" }).click();
    expect((await heard(page)).map((c) => c[0])).toEqual(["sendToPractice"]);
    await expect(page).toHaveURL(/#\/practice/);
  });

  test("saves the lens and says so", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Save this view" }).click();
    // Said once, by the shell: the screen has no line of its own for it.
    await expect(page.getByText(/^Saved A minor pentatonic/)).toHaveCount(1);
    await expect(screen(page).getByRole("status")).toHaveText("");
    expect(await withSession(page, (s) => s.explore.getState().savedLenses.map((l) => l.title))).toEqual(["A minor pentatonic, box 1 (E shape)"]);
  });

  test("copies the link and says so", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByText(/^Link copied/)).toHaveCount(1);
    await expect(screen(page).getByRole("status")).toHaveText("");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/#\/explore\/.+/);
  });

  test("gives the link to copy by hand when the browser will not", async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("no")) }, configurable: true });
    });
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByText(/did not let the link be copied/)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Link" })).toHaveValue(/#\/explore\/.+/);
  });
});

test.describe("states", () => {
  test("twelve notes on the whole neck: every note marked, the neck still named and playable", async ({ page }) => {
    await open(page);
    await page.getByRole("radio", { name: "Intervals", exact: true }).click();
    const filter = page.getByRole("textbox", { name: "Type the intervals" });
    await filter.fill("1 b2 2 b3 3 4 b5 5 b6 6 b7 7");
    await filter.press("Enter");
    const n = await withSession(page, (s) => s.explore.getState().markers.length);
    expect(n).toBeGreaterThan(100);
    await expect(page.locator(`${NECK} [data-marker]`)).toHaveCount(n);
    // A note on the far side of the neck can be reached by scrolling.
    await expect(page.getByRole("button", { name: "Save this view" })).toBeVisible();
    await page.getByRole("button", { name: "Save this view" }).click();
    await expect(page.getByText("No scale holds all of these intervals")).toBeVisible();
  });

  test("a chord with no playable voicing says so", async ({ page }) => {
    await mount(page, { steps: [["setLens", { type: "chord", quality: "maj7" }]], patch: { voicings: [], voicingIndex: 0 } });
    await expect(page.getByText(/no playable shape/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Next voicing" })).toHaveCount(0);
  });

  test("a lens with no positions says so and offers the whole neck", async ({ page }) => {
    await mount(page, { patch: { position: { system: "box", systems: [{ value: "box", label: "Boxes" }], current: null, index: 0, count: 0 }, markers: [], membership: {} } });
    await expect(page.getByText("No positions to show")).toBeVisible();
    await page.getByRole("button", { name: "Show the whole neck" }).click();
  });

  test("notes that make no chord", async ({ page }) => {
    await mount(page, {
      steps: [["setLens", { type: "chord", quality: "maj" }]],
      patch: { designer: { active: true, notes: [{ string: 1, fret: 1 }, { string: 2, fret: 1 }, { string: 3, fret: 1 }], name: null, alternatives: [], diagram: null } },
    });
    await expect(page.getByRole("heading", { name: "No chord matches" })).toBeVisible();
    await expect(page.locator(".explore-designer-says").getByText("Move a note or add one")).toBeVisible();
    await expect(page.locator('[data-part="picked"]')).toHaveCount(3);
  });
});

const WINDOWS = [
  { width: 1180, height: 820 },
  { width: 1440, height: 900 },
  { width: 1889, height: 1449 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
] as const;

test.describe("the neck keeps the shape of a fretboard on every window", () => {
  const lenses: [string, (page: Page) => Promise<unknown>][] = [
    ["a box", async () => undefined],
    ["a position of three notes a string", (page) => withSession(page, (s) => s.explore.commands.setLens({ type: "scale", scale: "dorian" })).then(() => withSession(page, (s) => s.explore.commands.setPositionSystem("3nps")))],
    ["a chord", (page) => withSession(page, (s) => s.explore.commands.setLens({ type: "chord", quality: "m7" }))],
    ["an arpeggio", (page) => withSession(page, (s) => s.explore.commands.setLens({ type: "arpeggio", quality: "m7" }))],
    ["triads", (page) => withSession(page, (s) => s.explore.commands.setLens({ type: "triads", quality: "maj" }))],
    ["an overlay", (page) => withSession(page, (s) => s.explore.commands.setOverlay({ type: "chord", root: { letter: "A", accidental: 0 }, quality: "m7" }))],
  ];

  for (const size of WINDOWS) {
    for (const [name, show] of lenses) {
      test(`${name} at ${size.width} by ${size.height}: long and low, every note drawn inside it`, async ({ page }) => {
        await page.setViewportSize(size);
        await open(page);
        await show(page);
        await page.waitForTimeout(150);
        await expectFretboardShape(page);
        const shape = await shapeOfNeck(page);
        // Where the neck is wide it shows more frets, not wider ones.
        if (size.width >= 1889) expect(shape.frets, JSON.stringify(shape)).toBeGreaterThanOrEqual(12);
        const stray = await page.evaluate((neckSelector) => {
          const svg = document.querySelector(neckSelector) as SVGElement;
          const room = svg.getBoundingClientRect();
          return [...svg.querySelectorAll("[data-marker]")].filter((m) => {
            const b = m.getBoundingClientRect();
            return b.left < room.left - 1 || b.right > room.right + 1 || b.top < room.top - 1 || b.bottom > room.bottom + 1;
          }).length;
        }, NECK);
        expect(stray).toBe(0);
        // (At 1180 triads show 12 frets and scroll across, as they did.)
        if (size.width >= 1440) expect(await page.locator(".explore-neck").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }

  // Every lens that can show the whole neck: on a desk it fits the width, as low as each fret twice as long as the strings are apart, or the strings as close as a marker allows.
  const across: [string, (page: Page) => Promise<unknown>][] = [
    ["intervals", (page) => page.getByRole("radio", { name: "Intervals", exact: true }).check()],
    ["a scale over the whole neck", (page) => withSession(page, (s) => s.explore.commands.setPositionSystem("whole"))],
    ["triads", (page) => withSession(page, (s) => s.explore.commands.setLens({ type: "triads", quality: "maj" }))],
  ];
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1889, height: 1449 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
  ]) {
    for (const [name, show] of across) {
      test(`${name} at ${size.width} by ${size.height}: across the neck, flat, and no scrolling sideways`, async ({ page }) => {
        await page.setViewportSize(size);
        await open(page);
        await show(page);
        await page.waitForTimeout(150);
        await expectFretboardShape(page);
        const shape = await shapeOfNeck(page);
        if (name !== "triads") expect(shape.frets, JSON.stringify(shape)).toBe(24);
        expect(await page.locator(".explore-neck").evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      });
    }
  }

  test("intervals at 1889 by 1449: the whole neck in the width, long and low, and the picture is taken", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await open(page);
    await page.getByRole("radio", { name: "Intervals", exact: true }).check();
    await page.waitForTimeout(150);
    const shape = await shapeOfNeck(page);
    expect(shape.frets).toBe(24);
    // About 9 to 1 where the strings may come that close; here a marker keeps them 46 pixels apart.
    expect(shape.ratio, JSON.stringify(shape)).toBeGreaterThanOrEqual(5.5);
    await expect(screen(page)).toHaveScreenshot("explore-intervals.png", SNAPSHOT);
  });

  test("at 1180 by 820 the frets in view are the few round the position, as before", async ({ page }) => {
    await open(page);
    expect((await shapeOfNeck(page)).frets).toBeLessThanOrEqual(6);
  });

  test("at 1889 by 1449 the position sits near the middle of 12 frets or more, with the outline, and the picture is taken", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await open(page);
    await page.waitForTimeout(150);
    const shape = await shapeOfNeck(page);
    expect(shape.frets).toBeGreaterThanOrEqual(12);
    expect(shape.ratio).toBeGreaterThanOrEqual(4 - 0.02);
    await expect(page.locator(`${NECK} [data-layer="outline"]`)).toHaveCount(1);
    await expect(screen(page)).toHaveScreenshot("explore-wide.png", SNAPSHOT);
  });

  test("the grid, Lower and Higher and what is said agree with the frets drawn, and a view moved by hand outlasts a resize", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await open(page);
    await page.waitForTimeout(150);
    const state = (): Promise<{ lo: number; hi: number }> => withSession(page, (s) => ({ lo: s.explore.getState().neck.frets.loFret, hi: s.explore.getState().neck.frets.hiFret }));
    const cellsOn = async (string: number): Promise<number[]> =>
      (await page.locator(`[role="gridcell"][data-cell^="${string}:"]`).evaluateAll((cs) => cs.map((c) => Number(c.getAttribute("data-cell")?.split(":")[1])))).sort((a, b) => a - b);
    let view = await state();
    const frets = await cellsOn(1);
    expect(frets[frets.length - 1]).toBe(view.hi);
    expect(frets[0] === view.lo || frets[0] === view.lo + 1 || frets[0] === 0).toBe(true);
    await page.getByRole("button", { name: "Higher frets" }).click();
    view = await state();
    await expect(page.locator(".explore-status")).toHaveText(new RegExp(`^Frets ${view.lo} to ${view.hi}`));
    expect((await cellsOn(1)).at(-1)).toBe(view.hi);
    // Moved by hand, then the window shrinks and grows again: the place is kept.
    await page.getByRole("button", { name: "Higher frets" }).click();
    const moved = await state();
    await page.setViewportSize({ width: 1180, height: 820 });
    await page.waitForTimeout(250);
    expect((await state()).lo).toBe(moved.lo);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForTimeout(250);
    expect((await state()).lo).toBe(Math.min(moved.lo, 24 - ((await state()).hi - (await state()).lo)));
  });
});

test.describe("the rest of the scale, faint round the position", () => {
  const faint = (page: Page): Locator => page.locator(`${NECK} [data-marker][data-tier="dimmed"]`);

  test("shows where the box leads, and the outline stays the first thing the eye finds", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await open(page);
    await page.waitForTimeout(150);
    expect(await faint(page).count()).toBeGreaterThan(15);
    await expect(page.getByLabel("What the markers mean")).toContainText("Rest of the scale");
    // The outline is ink at the plain weight over a grey ground; the faint notes are grey and dotted, small, and have no ground of their own.
    const outline = await page.locator(`${NECK} [data-part="position-outline"]`).first().evaluate((el) => ({ stroke: el.getAttribute("stroke"), width: Number(el.getAttribute("stroke-width")) }));
    expect(outline.stroke?.toLowerCase()).toBe("#121212");
    const discs = await faint(page).evaluateAll((ms) => ms.map((m) => ({ stroke: m.querySelector("[data-part=disc]")?.getAttribute("stroke")?.toLowerCase() ?? null, dash: m.querySelector("[data-part=disc]")?.getAttribute("stroke-dasharray") ?? null })));
    for (const d of discs) {
      expect(d.stroke).not.toBe("#121212");
      expect(d.dash).not.toBeNull();
    }
    await expect(screen(page)).toHaveScreenshot("explore-faint.png", SNAPSHOT);
  });

  test("a faint note says it is outside the position, is found by the keyboard and sounds when it is pressed", async ({ page }) => {
    await open(page);
    const note = page.locator(`${NECK} [data-marker][data-tier="dimmed"]`).first();
    const where = await note.evaluate((m) => `${m.getAttribute("data-string")}:${m.getAttribute("data-fret")}`);
    const target = cell(page, Number(where.split(":")[0]), Number(where.split(":")[1]));
    await expect(target).toHaveAttribute("aria-label", /, outside Box 1$/);
    await tabToNeck(page);
    await target.focus();
    await page.keyboard.press("Enter");
    const calls = await heard(page);
    expect(calls.at(-1)).toEqual(["auditionNote", Number(where.split(":")[0]), Number(where.split(":")[1])]);
    await target.click();
    expect((await heard(page)).length).toBe(calls.length + 1);
  });

  test("a hidden degree is gone from both tiers, and an overlay keeps the faint layer of the first pattern", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await open(page);
    await page.waitForTimeout(150);
    const before = await faint(page).count();
    await page.getByRole("group", { name: "Degrees shown" }).getByRole("button", { name: /^b3/ }).click();
    const after = await faint(page).count();
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before);
    await page.getByRole("button", { name: "Add overlay" }).click();
    const sheet = page.getByRole("dialog", { name: "Overlay" });
    await sheet.getByRole("combobox", { name: "Chord type" }).selectOption({ label: "m7" });
    await sheet.getByRole("button", { name: "Close" }).click();
    expect(await faint(page).count()).toBeGreaterThan(0);
    await expect(page.getByLabel("What the markers mean")).toContainText("Rest of the scale");
  });
});

test.describe("at other sizes", () => {
  test("narrow: nothing is cut off at 390 by 844", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    // The shell's bar along the bottom is fixed to the window: in a picture of the whole screen it would lie across the middle of it.
    await page.addStyleTag({ content: ".shell-bottom { visibility: hidden; }" });
    await expect(screen(page)).toHaveScreenshot("explore-narrow.png", SNAPSHOT);
    await expectNothingCut(page);
    await expectNoTextOverflow(page);
  });

  test("a phone on its side: nothing is cut off at 844 by 390", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await open(page);
    await expectNothingCut(page);
  });

  test("at 200% text it keeps to one column where there is no room, and nothing overlaps or is cut", async ({ page }) => {
    for (const size of [{ width: 1180, height: 820 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await open(page);
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await expectNothingCut(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `the page at ${String(size.width)}`).toBeLessThanOrEqual(0);
      // The words of the position stepper fit their buttons.
      const cut = await page.evaluate(() => [...document.querySelectorAll(".explore-positions button")].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
      expect(cut, `the position buttons at ${String(size.width)}`).toEqual([]);
      await expectNoOverlap(page, [".explore-rail", ".explore-neck-area", ".explore-band"]);
      // The band's two halves do not run into each other either.
      await expectNoOverlap(page, [".explore-positions", ".explore-detail"]);
      await expectNoTextOverflow(page);
    }
    await page.setViewportSize({ width: 1180, height: 820 });
    await open(page);
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await expect(screen(page)).toHaveScreenshot("explore-200.png", SNAPSHOT);
  });

  test("the root dial gives up its ring for the list where cells of 44 pixels do not fit, and fits the sheet at every width", async ({ page }) => {
    for (const width of [320, 360, 390, 600]) {
      await page.setViewportSize({ width, height: 700 });
      await open(page);
      await page.getByRole("radio", { name: "Chord", exact: true }).click();
      await page.getByRole("button", { name: /^Root: / }).click();
      const sheet = page.getByRole("dialog", { name: "Root" });
      await expect(sheet.getByRole("combobox", { name: /list/i })).toBeVisible();
      const cut = await sheet.evaluate((el) => {
        const room = el.getBoundingClientRect();
        const cells = [...el.querySelectorAll("[data-dial]")].map((c) => c.getBoundingClientRect());
        return {
          sideways: el.scrollWidth - el.clientWidth,
          count: cells.length,
          least: Math.min(...cells.map((c) => Math.min(c.width, c.height))),
          outside: cells.filter((c) => c.left < room.left || c.right > room.right || c.top < room.top || c.bottom > room.bottom).length,
        };
      });
      expect(cut.sideways, `${width}`).toBeLessThanOrEqual(0);
      // Either the whole ring, every cell in the sheet and a target, or the list alone.
      if (cut.count > 0) {
        expect(cut.count, `${width}`).toBe(12);
        expect(cut.least, `${width}`).toBeGreaterThanOrEqual(44);
        expect(cut.outside, `${width}`).toBe(0);
      } else {
        expect(width, "a ring that fits is shown").toBeLessThan(360);
      }
      if (width === 320) await expect(sheet).toHaveScreenshot("explore-dial-320.png", SNAPSHOT);
      if (width === 390) await expect(sheet).toHaveScreenshot("explore-dial-390.png", SNAPSHOT);
      await page.keyboard.press("Escape");
    }
  });

  test("a chord is whole at the narrow size too", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await expectNothingCut(page);
  });
});

/** Every control is inside the window across, apart from what sits in the neck's own scroller. */
async function expectNothingCut(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const cut = await page.evaluate(() => {
    const width = window.innerWidth;
    return [...document.querySelectorAll(".explore button, .explore input:not([type=radio]), .explore select, .explore h2, .explore dt, .explore dd, .explore-rail, .explore-band, .explore-detail")]
      .filter((el) => el.closest(".explore-neck") === null)
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 0 && (box.right > width + 0.5 || box.left < -0.5))
      .map(({ el }) => `${el.tagName} ${(el.textContent ?? el.getAttribute("aria-label") ?? "").slice(0, 30)}`);
  });
  expect(cut).toEqual([]);
}

test("makes no errors in the console", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  await open(page);
  await page.getByRole("radio", { name: "Chord", exact: true }).click();
  await page.getByRole("radio", { name: "Triads", exact: true }).click();
  await page.getByRole("radio", { name: "Intervals", exact: true }).click();
  await page.getByRole("radio", { name: "Scale", exact: true }).click();
  expect(problems).toEqual([]);
});

/** No text runs out of the box it is in, anywhere on the screen but in the neck\x27s own scroller. */
async function expectNoTextOverflow(page: Page): Promise<void> {
  const over = await page.evaluate(() =>
    [...document.querySelectorAll(".explore *")]
      .filter((el) => el.closest(".explore-neck") === null && !(el instanceof SVGElement))
      .filter((el) => {
        const box = el as HTMLElement;
        return box.clientWidth > 0 && box.scrollWidth > box.clientWidth + 1 && getComputedStyle(box).overflowX === "visible";
      })
      .map((el) => `${el.tagName}.${el.className} ${(el.textContent ?? "").slice(0, 24)} ${(el as HTMLElement).scrollWidth}>${(el as HTMLElement).clientWidth}`),
  );
  expect(over).toEqual([]);
}

/** No two of these boxes cover each other. */
async function expectNoOverlap(page: Page, selectors: readonly string[]): Promise<void> {
  const boxes = await page.evaluate(
    (list) =>
      list.map((selector) => {
        const r = document.querySelector(selector)?.getBoundingClientRect();
        return r === undefined ? null : { selector, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
    selectors,
  );
  for (const [i, a] of boxes.entries()) {
    expect(a, selectors[i]).not.toBeNull();
    for (const b of boxes.slice(i + 1)) {
      if (a === null || b === null) continue;
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      expect(across > 1 && down > 1, `${a.selector} and ${b.selector} overlap`).toBe(false);
    }
  }
}
