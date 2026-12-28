import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { clippedText, leastTarget } from "./support/layout";
import { CHORDS, BASS, LONG_TITLE, ONE_BAR, RING, RING_PLAIN, SONG, TORTURE, FOUR_TRACKS, SWEEP } from "../test/play/support/pieces";

/**
 * The Play screen in a real browser, at the stand size, on the real session:
 * the pieces are imported through the worker and played on the audio clock.
 * States that are hard to reach (a file whose timing cannot be trusted, sound
 * that failed) go through a fake session on top of the app's own.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 100 } as const;
const BLUES = "blues-12bar-bm";
/** Where the browser keeps the note of where the player was. */
const PLACE_KEY = "guitar-tutor-place";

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
async function show(page: Page, id: string): Promise<void> {
  expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page.locator(".play")).toBeVisible();
}

async function openFixture(page: Page, name = BLUES): Promise<string> {
  const [id = ""] = await openApp(page, { fixtures: [name] });
  await show(page, id);
  return id;
}

/** Where the regions of the screen are, in the window, and how tall the page is. */
async function layout(
  page: Page,
): Promise<{ scroll: number; inner: number; neck: { top: number; bottom: number; height: number }; numbers: number; transport: { top: number; bottom: number; height: number } }> {
  return page.evaluate(() => {
    const at = (selector: string): { top: number; bottom: number; height: number } => {
      const b = document.querySelector(selector)?.getBoundingClientRect();
      return { top: b?.top ?? 0, bottom: b?.bottom ?? 0, height: b?.height ?? 0 };
    };
    // The drawing has a blank band under its fret numbers; what must be clear of the transport is the numbers.
    const numbers = Math.max(...[...document.querySelectorAll("svg[data-neck] text")].map((t) => t.getBoundingClientRect().bottom));
    // `scroll` is where the play area ends (the controls are its last row): what stands under it, the shape, the track and the form, is what the page scrolls to (CX-05).
    return { scroll: Math.ceil((document.querySelector(".play-first")?.getBoundingClientRect().bottom ?? 0) + (document.querySelector(".play-transport")?.getBoundingClientRect().height ?? 0) + window.scrollY), inner: window.innerHeight, neck: at("svg[data-neck]"), numbers, transport: at(".play-transport") };
  });
}

/** The controls a hand can use now: not inert, not hidden, and not inside the ribbon or the form grid, which are places to point at more than controls. */
const usable = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".play :is(button, input, [role=slider], a[href], select, textarea)")]
      .filter((el) => !el.closest("[inert], .op-ribbon, .play-form") && el.checkVisibility({ visibilityProperty: true }))
      .map((el) => el.getAttribute("aria-label") ?? (el.matches("input[type=radio]") ? el.closest("label")?.textContent : el.matches("input[type=checkbox]") ? (el.closest("label")?.textContent ?? "").replace(/\s*(on|off)$/, "") : el.textContent) ?? ""),
  );

const play = (page: Page): ReturnType<Page["locator"]> => page.locator(".play");
/** The button that opens More, whatever its second line says. */
const moreButton = (page: Page): ReturnType<Page["locator"]> => page.getByRole("button", { name: /^More/ });
/** Opens More and gives its sheet. */
async function openMore(page: Page): Promise<ReturnType<Page["locator"]>> {
  await moreButton(page).click();
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  return sheet;
}
/** The loop's control in the row (the `flow` layout): a field that says which bars are looped and opens the loop panel. */
const loopField = (page: Page): ReturnType<Page["locator"]> => page.getByRole("button", { name: /^Loop (off|bars? \d)/ });
const transport = (page: Page) => withSession(page, (s) => s.play.getState().transport);
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };

test("the main state: a piece with chords, paused, with every region of 5.2", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, CHORDS));
  await withSession(page, (s) => s.play.commands.seekBar(6));
  await expect(page.getByRole("heading", { level: 1, name: "Twelve bars with chords" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stand view", exact: true })).toBeVisible();
  await expect(page.getByRole("slider", { name: "Position" })).toBeVisible();
  await expect(page.getByText("Fingering: suggested")).toBeVisible();
  await expect(page.locator("svg[data-neck]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  // The whole window, shell and all: the picture shows that everything is on it.
  await expect(page).toHaveScreenshot("main.png", SNAPSHOT);
});

for (const piece of [
  { name: "with a form grid", chords: true },
  { name: "without one", chords: false },
]) {
  test(`header, ribbon, ${piece.name}, lens line, the neck with its fret numbers and the whole transport fit the window without scrolling`, async ({ page }) => {
    if (piece.chords) {
      await openApp(page);
      await show(page, await add(page, CHORDS));
    } else await openFixture(page);
    expect(await page.locator(".play-form").count()).toBe(piece.chords ? 1 : 0);
    const l = await layout(page);
    expect(l.scroll, "the page is not taller than the window").toBeLessThanOrEqual(l.inner);
    // The shape of a fretboard (04 section 3: at least 4 times as long as high) outranks the 45% of section 1: at 1180 by 820 the neck is 319 px, 39%.
    expect(l.neck.height / l.inner, "the neck is at least 38% of the window").toBeGreaterThanOrEqual(0.38);
    expect(l.numbers, "the fret numbers are above the transport").toBeLessThanOrEqual(l.transport.top + 1);
    expect(l.transport.bottom).toBeLessThanOrEqual(l.inner);
    // Nothing is under the transport: the bottom of the neck can be hit by the pointer.
    const covered = await page.evaluate(() => {
      const numbers = [...document.querySelectorAll("svg[data-neck] text")].map((t) => t.getBoundingClientRect());
      const low = numbers.reduce((a, b) => (b.bottom > a.bottom ? b : a));
      return document.elementFromPoint(low.left + low.width / 2, low.top + low.height / 2)?.closest(".play-transport") != null;
    });
    expect(covered).toBe(false);
  });
}

test("every control of the transport is the density's control, no larger (DX-02, DX-09); the others are as large as the density asks", async ({ page }) => {
  await openFixture(page);
  // The transport of the play area has the controls of every screen (DX-02: 32 px with a mouse, 44 on touch), no longer 56 px (Stand view keeps its large ones).
  // A control is as wide as its words and padding, so across it only has the density's least.
  const least = await leastTarget(page);
  const sizes = (selector: string, across: number, down: number): Promise<string[]> =>
    page.locator(selector).evaluateAll(
      (els, [a, d]) =>
        els
          .map((el) => ({ name: el.getAttribute("aria-label") ?? el.textContent ?? "", box: el.parentElement?.matches(".op-choice-option") ? el.parentElement.getBoundingClientRect() : el.getBoundingClientRect() }))
          .filter((c) => c.box.width > 0 && (c.box.width < (a ?? 0) || c.box.height < (d ?? 0)))
          .map((c) => `${c.name}: ${Math.round(c.box.width)}x${Math.round(c.box.height)}`),
      [across, down],
    );
  expect(await sizes(".play-transport button, .play-transport input[type=radio]", least.across, least.down)).toEqual([]);
  const tall = await page.locator(".play-transport button").evaluateAll(
    (els, most) => els.filter((el) => el.checkVisibility() && el.getBoundingClientRect().height > most).map((el) => `${el.getAttribute("aria-label") ?? el.textContent ?? ""}: ${String(Math.round(el.getBoundingClientRect().height))}`),
    least.down + 1.5,
  );
  expect(tall, "no taller than the density's control").toEqual([]);
  // The others: 44 px each way on touch, 32 px tall with a mouse (6.1 rule 6, DX-02).
  expect(await sizes(".play button, .play [role=slider], .play input[type=radio]", least.across, least.down)).toEqual([]);
});

test("while it plays a hand reaches pause, back, the speed, loop, More and Stand view and nothing else, and nothing moves", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, CHORDS));
  expect(await usable(page)).toEqual(expect.arrayContaining(["Play", "More, count-in: off"]));
  const boxes = (): Promise<number[][]> =>
    page.evaluate(() =>
      [".play-head", ".op-ribbon", "svg[data-neck]", ".play-transport", ".play-speed"].map((selector) => {
        const b = document.querySelector(selector)?.getBoundingClientRect();
        return [b?.x ?? 0, b?.y ?? 0, b?.width ?? 0, b?.height ?? 0].map(Math.round);
      }),
    );
  const loopAt = async (): Promise<number[]> => {
    const b = (await loopField(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    return [b.x, b.y, b.width, b.height].map(Math.round);
  };
  const before = { boxes: await boxes(), loop: await loopAt(), page: (await layout(page)).scroll };
  await withSession(page, (s) => s.play.commands.play());
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const names = await usable(page);
  // Stay on this shape comes first: it is in the info row over the tab (DX-09), no longer under the controls. The song map is over the row.
  expect(names, "what a hand can reach while it plays").toEqual([
    "Stay on this shape",
    "Song map",
    "Pause",
    "Back to start",
    "Previous bar",
    "Bar 1 of 12",
    "Next bar",
    "\u2212 Decrease speed",
    "Speed 100%",
    "+ Increase speed",
    "Loop off",
    "Clear loop",
    "Bookmark",
    "More, count-in: off",
    "Stand view",
  ]);
  // Where each piece stands is the same, since the away controls only go unseen.
  expect(await boxes(), JSON.stringify(before.boxes)).toEqual(before.boxes);
  expect(await loopAt()).toEqual(before.loop);
  expect((await layout(page)).scroll).toBe(before.page);
  await withSession(page, (s) => s.play.commands.pause());
  expect(await usable(page)).toEqual(expect.arrayContaining(["Play", "More, count-in: off"]));
});

test("nothing in the transport goes away while it plays, so the focus stays where it was", async ({ page }) => {
  await openFixture(page);
  await moreButton(page).focus();
  await withSession(page, (s) => s.play.commands.play());
  await expect(moreButton(page)).toBeFocused();
  await withSession(page, (s) => s.play.commands.pause());
  await loopField(page).focus();
  await withSession(page, (s) => s.play.commands.play());
  await expect(loopField(page)).toBeFocused();
});

test("More opens and closes with the focus kept: on its button, with the sheet's first control in between", async ({ page }) => {
  await openFixture(page);
  await moreButton(page).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "More" });
  await expect(sheet).toBeVisible();
  expect(await sheet.evaluate((el) => el.contains(document.activeElement)), "the focus is in the sheet").toBe(true);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
  // And with the Close button, and while the piece plays.
  await withSession(page, (s) => s.play.commands.play());
  await moreButton(page).click();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(moreButton(page)).toBeFocused();
  await withSession(page, (s) => s.play.commands.pause());
});

test("More holds count-in, Play by and the neck options (the bar only where the row has no room), and says the count-in on its own second line", async ({ page }) => {
  await openFixture(page);
  await expect(moreButton(page)).toContainText("count-in: off");
  const sheet = await openMore(page);
  await expect(sheet.getByRole("radio", { name: "Off" })).toBeChecked();
  await sheet.getByRole("radio", { name: "1 bar" }).check();
  expect((await transport(page))?.countIn).toBe(1);
  await expect(sheet.getByRole("radio", { name: "Time" })).toBeChecked();
  await expect(sheet.getByRole("textbox", { name: "Go to bar" }), "it is in the row").toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Neck options" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(moreButton(page)).toContainText("count-in: 1 bar");
  await expect(moreButton(page)).toHaveAccessibleName("More, count-in: 1 bar");
  await withSession(page, (s) => s.play.commands.setCountIn(2));
  await expect(moreButton(page)).toContainText("count-in: 2 bars");
});

test("the neck options are reached from More, also while the piece plays", async ({ page }) => {
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.play());
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const sheet = await openMore(page);
  await sheet.getByRole("button", { name: "Neck options" }).click();
  const options = page.getByRole("dialog", { name: "Neck options" });
  await expect(options.getByRole("radio", { name: "Across the strings" })).toBeVisible();
  // The one on top closes first, and the focus is back on the button that opened it.
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Neck options" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(moreButton(page)).toBeFocused();
  expect((await transport(page))?.playing, "and it was playing all the while").toBe(true);
  await withSession(page, (s) => s.play.commands.pause());
});

/** A speed preset: the pop-up of the speed field is opened first, if it is not. */
async function presetOf(page: Page, name: string): Promise<ReturnType<Page["locator"]>> {
  if (!(await page.locator(".play-speed-pop").isVisible())) await page.getByRole("button", { name: /^Speed \d+%/ }).click();
  return page.locator(".play-speed-pop").getByRole("button", { name, exact: true });
}

test("the speed has three presets and steps of 5 from 25 to 100: the preset that is chosen is filled, and another speed stands alone", async ({ page }) => {
  await openFixture(page);
  // The presets are in the pop-up of the speed field (CX-05): it is opened to read or to choose one, and a choice closes it.
  const preset = (name: string): Promise<ReturnType<Page["locator"]>> => presetOf(page, name);
  await expect(await preset("100%")).toHaveAttribute("aria-pressed", "true");
  await (await preset("50%")).click();
  expect((await transport(page))?.speed).toBeCloseTo(0.5, 2);
  await expect(page.locator("output", { hasText: "50%" })).toBeVisible();
  await expect(await preset("50%")).toHaveAttribute("aria-pressed", "true");
  await (await preset("75%")).click();
  expect((await transport(page))?.speed).toBeCloseTo(0.75, 2);
  await page.getByRole("button", { name: "Decrease speed" }).click();
  expect((await transport(page))?.speed).toBeCloseTo(0.7, 2);
  for (const name of ["50%", "75%", "100%"]) await expect(await preset(name)).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("output", { hasText: "70%" })).toBeVisible();
  for (let i = 0; i < 9; i++) await page.getByRole("button", { name: "Decrease speed" }).click();
  expect((await transport(page))?.speed).toBeCloseTo(0.25, 2);
  await expect(page.locator("output")).toHaveText("25%");
  await (await preset("100%")).click();
  expect((await transport(page))?.speed).toBe(1);
  await expect(await preset("100%")).toHaveAttribute("aria-pressed", "true");
});

test("the speed pop-up: opening puts the focus on the chosen preset, Tab only browses, a press chooses and closes (also the speed it already has), Escape goes back to the field", async ({ page }) => {
  await openFixture(page);
  const field = page.getByRole("button", { name: "Speed 100%" });
  await expect(field).toHaveAccessibleDescription("Choose 50, 75 or 100 percent");
  await field.click();
  const pop = page.locator(".play-speed-pop");
  await expect(pop.getByRole("button", { name: "100%", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(pop.getByRole("button", { name: "75%", exact: true })).toBeFocused();
  expect((await transport(page))?.speed, "browsing chooses nothing").toBe(1);
  await expect(pop).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();
  await expect(field).toBeFocused();
  // The speed it already has closes it too.
  await field.click();
  await pop.getByRole("button", { name: "100%", exact: true }).click();
  await expect(pop).toBeHidden();
  await expect(field).toBeFocused();
  await field.click();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  expect((await transport(page))?.speed).toBeCloseTo(0.75, 2);
  await expect(pop).toBeHidden();
  await expect(page.getByRole("button", { name: "Speed 75%" })).toBeFocused();
});

test("with 200% text the info row wraps instead of widening the page, and no caption or toggle label in the controls is cut", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openFixture(page);
  // DX-09: no column beside the tab at any size; the song's details are in the info row.
  await expect(page.locator(".play-info")).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  await page.waitForTimeout(400);
  const info = await page.locator(".play-info").evaluate((el) => ({ right: el.getBoundingClientRect().right, scroll: el.scrollWidth - el.clientWidth }));
  expect(info.right, "the info row stays in the window").toBeLessThanOrEqual(1600);
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".play-transport .op-field-caption, .play-transport .op-field-value, .play-transport .op-toggle-name, .play-transport .op-toggle-state, .play-transport button")]
      .filter((el) => el.checkVisibility() && el.scrollWidth > el.clientWidth + 1)
      .map((el) => (el.textContent ?? "").trim().slice(0, 24)),
  );
  expect(cut, "text wider than its box").toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe("On a short window the shape's name, the finger legend and the import notes wait in More, with either density; Stay on this shape stays in the info row with a mouse, and waits in More too on touch; the focus stays when they move (DX-09)", () => {
  const density = async (page: Page, d: "mouse" | "touch"): Promise<void> => {
    await page.evaluate((v) => document.documentElement.setAttribute("data-density", v), d);
    await page.waitForTimeout(150);
  };
  const stayIn = (page: Page, where: string) => page.locator(where).getByRole("checkbox", { name: "Stay on this shape" });
  const notesIn = (page: Page, where: string) => page.locator(where).getByRole("button", { name: "Import notes (2)" });
  const more = (page: Page) => page.getByRole("button", { name: /^More/ });
  // The screen on a session with two import notes, in the shell at this size: a change of size is the shell's window changing, as the app's own session says it.
  const withNotes = async (page: Page, width: number, height: number, d: "mouse" | "touch"): Promise<void> => {
    await page.setViewportSize({ width, height });
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay(${JSON.stringify({ shell: { window: { width, height } }, play: { warningCount: 2 } })}))`);
    await density(page, d);
  };

  test("with a mouse on a short window: Stay in the info row, the shape's name and the legend in More", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 510 });
    await openFixture(page);
    await density(page, "mouse");
    await expect(stayIn(page, ".play-info")).toBeVisible();
    await expect(page.locator(".play-info .op-legend")).toHaveCount(0);
    await expect(page.locator(".play-info")).not.toContainText("Shape on the neck");
    await more(page).click();
    const sheet = page.getByRole("dialog", { name: "More" });
    await expect(sheet).toContainText("Shape on the neck");
    await expect(sheet.locator(".op-legend")).toBeVisible();
    await expect(sheet.getByRole("checkbox", { name: "Stay on this shape" })).toHaveCount(0);
  });

  test("on touch on a short window Stay waits in More too (the facts, Stay and the track of 44 px controls are wider than the row), and the whole shape is in the info row on a tall one", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 510 });
    await openFixture(page);
    await density(page, "touch");
    await expect(stayIn(page, ".play-info")).toHaveCount(0);
    await expect(page.locator(".play-info .op-legend")).toHaveCount(0);
    await more(page).click();
    const sheet = page.getByRole("dialog", { name: "More" });
    await expect(sheet).toContainText("Shape on the neck");
    await expect(sheet.locator(".op-legend")).toBeVisible();
    await expect(sheet.getByRole("checkbox", { name: "Stay on this shape" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1000, height: 820 });
    await expect(page.locator(".play-info .op-legend")).toBeVisible();
    await expect(page.locator(".play-info")).toContainText("Shape on the neck");
    await expect(stayIn(page, ".play-info")).toBeVisible();
  });

  test("Import notes with the focus going into More as the window gets short: the focus goes to More, whose face says how many there are", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 820 });
    await openFixture(page);
    await withNotes(page, 1000, 820, "touch");
    await notesIn(page, ".play-info").focus();
    await withNotes(page, 1000, 600, "touch");
    await expect(notesIn(page, ".play-info")).toHaveCount(0);
    await expect(more(page)).toBeFocused();
    await expect(more(page)).toContainText("2 import notes");
  });

  test("Import notes with the focus in More's sheet as the window grows: the sheet closes and Import notes in the info row has the focus", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    await openFixture(page);
    await withNotes(page, 1000, 600, "mouse");
    await more(page).click();
    const sheet = page.getByRole("dialog", { name: "More" });
    await sheet.getByRole("button", { name: "Import notes (2)" }).focus();
    await withNotes(page, 1000, 820, "mouse");
    await expect(sheet).toBeHidden();
    await expect(notesIn(page, ".play-info")).toBeFocused();
  });

  test("More's sheet open on something else as the window grows: it stays open, without the notes, and that keeps the focus", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    await openFixture(page);
    await withNotes(page, 1000, 600, "touch");
    await more(page).click();
    const sheet = page.getByRole("dialog", { name: "More" });
    const close = sheet.getByRole("button", { name: "Close" });
    await close.focus();
    await withNotes(page, 1000, 820, "touch");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Import notes (2)" })).toHaveCount(0);
    await expect(close).toBeFocused();
  });

  test("the loop field with the focus as the window crosses the line keeps it: it is not taken for the notes", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 820 });
    await openFixture(page);
    await density(page, "touch");
    const loop = loopField(page);
    await loop.focus();
    await page.setViewportSize({ width: 1000, height: 600 });
    await expect(loop).toBeFocused();
    await page.setViewportSize({ width: 1000, height: 820 });
    await expect(loop).toBeFocused();
  });

  test("mouse: Stay on this shape with the focus keeps it as the window crosses the line, both ways: it does not move", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 820 });
    await openFixture(page);
    await density(page, "mouse");
    await stayIn(page, ".play-info").focus();
    await page.setViewportSize({ width: 1000, height: 600 });
    await expect(page.locator(".play-info .op-legend")).toHaveCount(0);
    await expect(stayIn(page, ".play-info")).toBeFocused();
    await page.setViewportSize({ width: 1000, height: 820 });
    await expect(page.locator(".play-info .op-legend")).toBeVisible();
    await expect(stayIn(page, ".play-info")).toBeFocused();
  });

  test("touch: Stay with the focus going into More as the window gets short: the focus goes to More", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 820 });
    await openFixture(page);
    await density(page, "touch");
    await stayIn(page, ".play-info").focus();
    await page.setViewportSize({ width: 1000, height: 600 });
    await expect(stayIn(page, ".play-info")).toHaveCount(0);
    await expect(more(page)).toBeFocused();
  });

  test("touch: Stay with the focus in More's sheet as the window grows: the sheet closes and Stay in the info row has the focus", async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 600 });
    await openFixture(page);
    await density(page, "touch");
    await more(page).click();
    const sheet = page.getByRole("dialog", { name: "More" });
    await sheet.getByRole("checkbox", { name: "Stay on this shape" }).focus();
    await page.setViewportSize({ width: 1000, height: 820 });
    await expect(sheet).toBeHidden();
    await expect(stayIn(page, ".play-info")).toBeFocused();
  });
});

test("on a wide window the title is the first heading in the page, in the info row over the tab; there is no column beside the tab (DX-09)", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1100 });
  await openFixture(page);
  await expect(page.getByRole("complementary", { name: "Song details and fingering" })).toHaveCount(0);
  const first = await page.evaluate(() => document.querySelector(".play h1, .play h2, .play h3")?.closest(".play-info") !== null && document.querySelector(".play h1, .play h2, .play h3")?.tagName === "H1");
  expect(first, "the first heading is the title, in the info row").toBe(true);
  const [info, tab] = await Promise.all([page.locator(".play-info").boundingBox(), page.locator(".op-ribbon").boundingBox()]);
  expect((info?.y ?? 0) + (info?.height ?? 0)).toBeLessThanOrEqual((tab?.y ?? 0) + 1);
});

test("Loop starts on the current bar and names the bars; Clear takes it away; Back to start reads To loop start while it is set", async ({ page }) => {
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.seekBar(3));
  const clear = page.getByRole("button", { name: "Clear loop" });
  await expect(clear).toHaveAttribute("aria-disabled", "true");
  await loopField(page).click();
  await page.getByRole("button", { name: "1 bar" }).click();
  await expect(loopField(page)).toHaveAccessibleName("Loop bar 3");
  await withSession(page, (s) => s.play.commands.setLoopBars(3, 5));
  await expect(loopField(page)).toHaveAccessibleName("Loop bars 3 to 5");
  await expect(page.getByRole("button", { name: "To loop start" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Back to start" })).toHaveCount(0);
  await withSession(page, (s) => s.play.commands.seekBar(5));
  await page.getByRole("button", { name: "To loop start" }).click();
  await expect.poll(async () => (await transport(page))?.bar).toBe(3);
  await clear.click();
  expect((await transport(page))?.loop).toBeNull();
  await expect(clear).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Back to start" })).toBeVisible();
});

test("the loop is drawn on the tab with its two ends, which are dragged to bar lines", async ({ page }) => {
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.seekBar(1));
  await page.keyboard.press("l");
  await expect(page.locator('[data-part="loop"]')).toBeVisible();
  await expect(page.locator('[data-part="loop-fade"]').first()).toBeAttached();
  await withSession(page, (s) => s.play.commands.setLoopBars(1, 1));
  const start = page.getByRole("slider", { name: "Loop start", exact: true });
  const end = page.getByRole("slider", { name: "Loop end", exact: true });
  await expect(start).toHaveAttribute("aria-valuetext", "start of bar 1");
  await expect(end).toHaveAttribute("aria-valuetext", "end of bar 1");
  // Each is a 48 px target.
  for (const handle of [start, end]) {
    const b = (await handle.boundingBox()) ?? { width: 0, height: 0 };
    expect(b.width).toBeGreaterThanOrEqual(47.5);
    expect(b.height).toBeGreaterThanOrEqual(47.5);
  }
  // Drag the end on; it snaps to a bar line and the transport follows.
  const b = (await end.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  await page.mouse.move(b.x + 30, b.y + 12);
  await page.mouse.down();
  await page.mouse.move(b.x + 30 + 500, b.y + 12, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await transport(page))?.loop?.toBar).toBeGreaterThan(1);
  expect((await transport(page))?.loop?.fromBar).toBe(1);
});

test("a loop that crosses a repeat plays between its bars, pass after pass", async ({ page }) => {
  await openFixture(page, "repeat-endings");
  // The repeat is played out: the bars are counted as they are heard, and bar 4 is the first bar again.
  await withSession(page, (s) => s.play.commands.setLoopBars(2, 4));
  expect((await transport(page))?.loop).toMatchObject({ fromBar: 2, toBar: 4 });
  await withSession(page, (s) => s.play.commands.backToStart());
  expect((await transport(page))?.bar).toBe(2);
  await withSession(page, (s) => s.play.commands.play());
  const seen = new Set<number>();
  const started = Date.now();
  // Two bars of two seconds each, three of them: a pass is six seconds, and two and a half passes are fifteen.
  while (Date.now() - started < 15_000) {
    seen.add((await transport(page))?.bar ?? 0);
    await page.waitForTimeout(150);
  }
  await withSession(page, (s) => s.play.commands.pause());
  expect([...seen].sort((a, b) => a - b)).toEqual([2, 3, 4]);
});

test("the ends are slider by bars: the arrow keys move one, and the value is spoken in words", async ({ page }) => {
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.seekBar(2));
  await withSession(page, (s) => s.play.commands.setLoopBars(2, 3));
  const end = page.getByRole("slider", { name: "Loop end", exact: true });
  await end.focus();
  await page.keyboard.press("ArrowRight");
  await expect(end).toHaveAttribute("aria-valuetext", "end of bar 4");
  expect((await transport(page))?.loop).toMatchObject({ fromBar: 2, toBar: 4 });
  const start = page.getByRole("slider", { name: "Loop start", exact: true });
  await start.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(start).toHaveAttribute("aria-valuetext", "start of bar 1");
  expect((await transport(page))?.loop).toMatchObject({ fromBar: 1, toBar: 4 });
});

test("dragging the tab never makes or resizes a loop; the ends do", async ({ page }) => {
  await openFixture(page);
  const ribbon = await box(page, ".op-ribbon");
  const drag = async (): Promise<void> => {
    await page.mouse.move(ribbon.x + ribbon.width * 0.5, ribbon.y + 100);
    await page.mouse.down();
    await page.mouse.move(ribbon.x + ribbon.width * 0.8, ribbon.y + 100, { steps: 6 });
    await page.mouse.up();
  };
  await drag();
  expect((await transport(page))?.loop).toBeNull();
  await withSession(page, (s) => s.play.commands.seekBar(2));
  await withSession(page, (s) => s.play.commands.setLoopBars(2, 3));
  await drag();
  expect((await transport(page))?.loop).toMatchObject({ fromBar: 2, toBar: 3 });
});

test("the speed and the loop come back with the bar when the page is opened again", async ({ page }) => {
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.setLoopBars(2, 4));
  await withSession(page, (s) => s.play.commands.seekBar(3));
  await withSession(page, (s) => s.play.commands.setSpeed(0.75));
  const note = await page.evaluate((key) => localStorage.getItem(key), PLACE_KEY);
  expect(JSON.parse(note ?? "null")).toMatchObject({ bar: 3, speed: 75, loop: { from: 2, to: 4 } });
  await page.reload();
  await expect(page.locator(".play:not(.play-idle)")).toBeVisible();
  await expect.poll(async () => (await transport(page))?.speed).toBeCloseTo(0.75, 2);
  expect((await transport(page))?.loop).toMatchObject({ fromBar: 2, toBar: 4 });
  expect((await transport(page))?.playing).toBe(false);
  await expect(await presetOf(page, "75%")).toHaveAttribute("aria-pressed", "true");
});

test("the speed is read out when it is changed, and the bar, which moves by itself, is never read out", async ({ page }) => {
  await openFixture(page);
  expect(await page.locator(".play output").count()).toBe(1);
  await expect(page.locator(".play output")).toHaveText("100%");
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __live: string[] }).__live = seen;
    const watch = new MutationObserver((records) => {
      for (const r of records) seen.push(`${r.type}:${(r.target.textContent ?? "").trim()}`);
    });
    for (const el of document.querySelectorAll(".play-status, .play :is([role=alert], [aria-live], output)")) watch.observe(el, { subtree: true, childList: true, characterData: true });
  });
  await withSession(page, (s) => s.play.commands.setSpeed(1));
  await withSession(page, (s) => s.play.commands.play());
  await page.waitForTimeout(4600);
  await withSession(page, (s) => s.play.commands.pause());
  expect((await transport(page))?.bar, "bars went by").toBeGreaterThan(1);
  // Playing and pausing are said, once each, by the status region; nothing else is, and not the bar.
  expect((await page.evaluate(() => (window as unknown as { __live: string[] }).__live)).filter((h) => !/^childList:(Playing|Paused)?$/.test(h))).toEqual([]);
  await page.getByRole("button", { name: "Decrease speed" }).click();
  expect((await page.evaluate(() => (window as unknown as { __live: string[] }).__live)).filter((h) => !/^childList:(Playing|Paused)?$/.test(h))).toEqual(["characterData:95%"]);
});

test("play and pause, back to start, speed and the bar field's step work on the real player", async ({ page }) => {
  await openFixture(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => (await transport(page))?.playing).toBe(true);
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect.poll(async () => (await transport(page))?.playing).toBe(false);

  await page.getByRole("button", { name: "Decrease speed" }).click();
  expect((await transport(page))?.speed).toBeCloseTo(0.95, 2);
  await expect(page.locator("output", { hasText: "95%" })).toBeVisible();

  await page.getByRole("button", { name: "Next bar" }).click();
  await expect.poll(async () => (await transport(page))?.bar).toBe(2);
  const sheet = await openMore(page);
  await sheet.getByRole("radio", { name: "1 bar" }).check();
  expect((await transport(page))?.countIn).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Back to start" }).click();
  await expect.poll(async () => (await transport(page))?.bar).toBe(1);
});

test("L loops the bar and F enters and leaves Stage; the buttons do the same", async ({ page }) => {
  await openFixture(page);
  await page.keyboard.press("l");
  await expect.poll(async () => (await transport(page))?.loop?.fromBar).toBe(1);
  // The loop's field says which bars it holds; L takes the loop of the present bar away again.
  await expect(loopField(page)).toHaveAccessibleName("Loop bar 1");
  await page.keyboard.press("l");
  expect((await transport(page))?.loop).toBeNull();
  await expect(loopField(page)).toHaveAccessibleName("Loop off");
  await loopField(page).click();
  await page.getByRole("button", { name: "1 bar" }).click();
  expect((await transport(page))?.loop?.fromBar).toBe(1);
  await page.getByRole("button", { name: "Clear loop" }).click();
  expect((await transport(page))?.loop).toBeNull();

  await page.keyboard.press("f");
  await expect(page.locator(".play[data-stage]")).toBeVisible();
  await expect(page.getByRole("button", { name: "Leave stand view" })).toBeVisible();
  await page.keyboard.press("f");
  await expect(page.locator(".play[data-stage]")).toHaveCount(0);
  await page.getByRole("button", { name: "Stand view", exact: true }).click();
  await expect(page.locator(".play[data-stage]")).toBeVisible();
  await page.getByRole("button", { name: "Leave stand view" }).click();
  await expect(page.locator(".play[data-stage]")).toHaveCount(0);
});

test("entering Stage puts the focus on Leave Stage, leaving it puts the focus back on Stage, by button and by key", async ({ page }) => {
  await openFixture(page);
  await page.getByRole("button", { name: "Stand view", exact: true }).click();
  await expect(page.getByRole("button", { name: "Leave stand view" })).toBeFocused();
  await page.getByRole("button", { name: "Leave stand view" }).click();
  await expect(page.getByRole("button", { name: "Stand view", exact: true })).toBeFocused();
  // By key, with the focus on something that is not in Stage at all.
  await moreButton(page).focus();
  await page.keyboard.press("f");
  await expect(page.getByRole("button", { name: "Leave stand view" })).toBeFocused();
  await page.keyboard.press("f");
  await expect(page.getByRole("button", { name: "Stand view", exact: true })).toBeFocused();
});

test("a loop cleared with a handle focused gives the focus to the loop button", async ({ page }) => {
  await openFixture(page);
  await page.keyboard.press("l");
  const handle = page.getByRole("slider", { name: "Loop start", exact: true });
  await handle.focus();
  await withSession(page, (s) => s.play.commands.clearLoop());
  await expect(loopField(page)).toBeFocused();
});

test("tapping the ribbon seeks", async ({ page }) => {
  await openFixture(page);
  const ribbon = await box(page, ".op-ribbon");
  await page.mouse.click(ribbon.x + ribbon.width * 0.8, ribbon.y + 100);
  await expect.poll(async () => (await transport(page))?.bar).toBeGreaterThan(1);
});

test("a piece that starts late opens on its first note's bar, and taps to the left of the playhead go back past empty bars to bar 1", async ({ page }) => {
  await openApp(page);
  const rest = "r.1";
  const notes = "7.2.4 9.3.4 7.3.4 9.4.4";
  const bars = [rest, rest, rest, notes, rest, rest, notes, rest, rest, notes];
  const text = `\\title "Late"\n\\tempo 100\n\\track "Solo"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n${bars.join(" | ")}\n`;
  await show(page, await add(page, { name: "late", text }));
  const bar = async (): Promise<number> => (await transport(page))?.bar ?? 0;
  expect(await bar()).toBe(4);
  await withSession(page, (s) => s.play.commands.seekBar(10));
  const ribbon = await box(page, ".op-ribbon");
  // Every tap at the left edge goes back, also where the bar before is empty and its line is off the page.
  for (let taps = 0; taps < 20 && (await bar()) > 1; taps++) {
    const before = await withSession(page, (s) => s.play.frame.get()?.tick ?? 0);
    await page.mouse.click(ribbon.x + 6, ribbon.y + 100);
    await expect.poll(() => withSession(page, (s) => s.play.frame.get()?.tick ?? 0)).toBeLessThan(before);
  }
  expect(await bar()).toBe(1);
});

test("the neck options are out of the way until asked for, and show what the session has", async ({ page }) => {
  await openFixture(page);
  await expect(page.getByRole("radio", { name: "Along the string" })).toHaveCount(0);
  const more = await openMore(page);
  await more.getByRole("button", { name: "Neck options" }).click();
  const dialog = page.getByRole("dialog", { name: "Neck options" });
  await expect(dialog.getByRole("radio", { name: "Across the strings" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Next notes" })).toBeChecked();
  await dialog.getByRole("group", { name: "Color by" }).getByRole("radio", { name: "Finger" }).check();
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
  await expect(dialog).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a bend: the gauge shows the step, and with reduced motion it fills while the marker stays", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openFixture(page);
  await withSession(page, (s) => s.play.commands.seekToTick(480));
  const gauge = page.locator('[data-part="bend-gauge"]');
  // Paused on the bend the gauge has no place of its own (it is drawn over the room of what goes away while it plays): it is there while the piece plays.
  await expect(gauge).toHaveCount(0);
  await withSession(page, (s) => s.play.commands.play());
  await expect(gauge.first()).toBeVisible();
  await expect(gauge.first()).toContainText(/full/i);
  const fill = (await gauge.first().locator('[data-part="bend-fill"]').evaluate((el) => Number(el.getAttribute("data-fill")))) ?? 0;
  expect(fill).toBeGreaterThan(0);
  expect(fill).toBeLessThanOrEqual(1);
  const staying = await page.locator('svg[data-neck] [data-marker][data-kind="active"]').count();
  expect(staying).toBeGreaterThan(0);
  await withSession(page, (s) => s.play.commands.pause());
  // In Stage it is there paused too: the picture is of that.
  await withSession(page, (s) => s.play.commands.seekToTick(480));
  await page.keyboard.press("f");
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page.locator('[data-part="bend-gauge"]').first()).toBeVisible();
  await expect(play(page)).toHaveScreenshot("bend-reduced-motion.png", SNAPSHOT);
});

test("opening is said in the status region that was already there, and a failure is an alert", async ({ page }) => {
  await openApp(page, { hash: "#/play" });
  const region = await page.locator(".play-status").elementHandle();
  expect(region).not.toBeNull();
  const opened = withSession(page, (s) => s.play.commands.openItem("nothing-with-this-id"));
  expect(await opened).toMatchObject({ ok: false });
  await expect(page.getByRole("alert")).toContainText(/\w+/);
  expect(await page.locator(".play-status").elementHandle().then((h) => h?.evaluate((el, was) => el === was, region))).toBe(true);
});

test("with nothing open and an empty Library the screen says how to add a song, with the file button there", async ({ page }) => {
  await openApp(page, { hash: "#/play" });
  await expect(page.getByText("A tab scrolls past while the neck shows where your fingers go.")).toBeVisible();
  expect(await page.locator(".play-status").count(), "the status region is there before there is anything to say").toBe(1);
  await expect(play(page)).toHaveScreenshot("empty.png", SNAPSHOT);
  await expect(page.getByRole("button", { name: "Open the Library" })).toHaveCount(0);
  // A file chosen there is added and opened in the player.
  await page.locator("input[type=file]").setInputFiles({ name: "one-bar.atex", mimeType: "text/plain", buffer: Buffer.from(ONE_BAR.text) });
  await expect(page.locator("svg[data-neck]")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "One bar" })).toBeVisible();
});

test("with nothing open the songs of the Library are there, the one played last first, and one press opens one", async ({ page }) => {
  const [first = "", second = ""] = await openApp(page, { fixtures: ["blues-12bar-bm", "seven-string"] });
  // Played first, though added first: it goes to the top.
  await withSession(page, (s, id) => s.play.commands.openItem(id), first);
  await withSession(page, (s) => s.play.commands.play());
  await withSession(page, (s) => s.play.commands.pause());
  await page.goto("/#/play");
  // The piece just played would open by itself on this visit (see below); without it the list is there.
  await page.evaluate((key) => localStorage.removeItem(key), PLACE_KEY);
  await page.reload();
  const opens = page.getByRole("button", { name: /^Open / });
  await expect(opens).toHaveCount(2);
  await expect(opens.first()).toHaveAccessibleName(/blues/i);
  await expect(page.getByText("A tab scrolls past while the neck shows where your fingers go.")).toHaveCount(0);
  expect(second).not.toBe("");
  await opens.nth(1).click();
  await expect(page.locator("svg[data-neck]")).toBeVisible();
});

test("a reload opens the piece that was open, paused at the bar it was at, and shows nothing of it being opened", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  await withSession(page, (s, item) => s.play.commands.openItem(item), id);
  await withSession(page, (s) => s.play.commands.seekBar(5));
  await withSession(page, (s) => s.play.commands.play());
  await page.waitForTimeout(300);
  await withSession(page, (s) => s.play.commands.pause());
  const bar = await withSession(page, (s) => s.play.getState().transport?.bar ?? 0);
  expect(bar).toBeGreaterThanOrEqual(5);
  await page.reload();
  await expect(page.locator("svg[data-neck]")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const state = await withSession(page, (s) => ({ status: s.play.getState().status, itemId: s.play.getState().itemId, ...s.play.getState().transport }));
  expect(state).toMatchObject({ status: "ready", itemId: id, bar, playing: false });
  // The same on a fresh visit to Play from the address alone.
  await page.goto("about:blank");
  await page.goto("/#/play");
  await expect(page.locator("svg[data-neck]")).toBeVisible();
  expect(await withSession(page, (s) => s.play.getState().transport?.bar)).toBe(bar);
});

test("a reload on another screen opens the piece in the player without going to Play", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  await withSession(page, (s, item) => s.play.commands.openItem(item), id);
  await page.goto("/#/library");
  await page.reload();
  await expect.poll(() => withSession(page, (s) => s.play.getState().status)).toBe("ready");
  expect(new URL(page.url()).hash).toBe("#/library");
});

test("a note of a piece that is gone, a bar that is not there, or no sense at all shows the list, with nothing said", async ({ page }) => {
  const [id = ""] = await openApp(page, { fixtures: [BLUES] });
  const notes = [JSON.stringify({ id: "gone", bar: 3 }), JSON.stringify({ id, bar: 5000 }), "{broken"];
  for (const note of notes) {
    await page.evaluate(([key, text]) => localStorage.setItem(key ?? "", text ?? ""), [PLACE_KEY, note]);
    await page.goto("/#/play");
    await page.reload();
    await expect(page.getByRole("button", { name: /^Open / })).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(await withSession(page, (s) => ({ status: s.play.getState().status, message: s.play.getState().message }))).toEqual({ status: "empty", message: null });
  }
});

test.describe("states that go through the fake session", () => {
  async function mount(page: Page, options: Record<string, unknown>): Promise<void> {
    await openFixture(page);
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay(${JSON.stringify(options)}))`);
    await expect(page.locator(".play")).toBeVisible();
  }

  test("a refusal is announced each time, also the same one twice, in the one status region", async ({ page }) => {
    await mount(page, { refusePin: "There is no shape on the neck to stay on." });
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { __told: string[] }).__told = seen;
      const region = document.querySelector(".play-status");
      if (region === null) throw new Error("the status region is not mounted");
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if ((n.textContent ?? "").trim() !== "") seen.push((n.textContent ?? "").trim());
      }).observe(region, { subtree: true, childList: true, characterData: true });
    });
    await page.getByRole("checkbox", { name: "Stay on this shape" }).click();
    await page.getByRole("checkbox", { name: "Stay on this shape" }).click();
    await expect(page.locator(".play-status")).toHaveText("There is no shape on the neck to stay on.");
    expect(await page.evaluate(() => (window as unknown as { __told: string[] }).__told)).toEqual(Array(2).fill("There is no shape on the neck to stay on."));
    expect(await page.locator(".play-status, [role=alert]").count()).toBe(1);
  });

  test("when the timing is unclear only Step is offered, with its reason, and Next note is a control of the transport", async ({ page }) => {
    await mount(page, { timing: "unclear" });
    const next = (await page.getByRole("button", { name: "Next note" }).boundingBox()) ?? { width: 0, height: 0 };
    // The density's control, as every control in the transport (DX-02, DX-09), no longer 56 px; as wide as its words and padding, and at least as wide as it is tall.
    const least = await leastTarget(page);
    expect(next.height).toBeGreaterThanOrEqual(least.down);
    expect(next.width).toBeGreaterThanOrEqual(next.height);
    await expect(play(page)).toHaveScreenshot("step.png", SNAPSHOT);
    // The reason is in More, where Play by would be.
    const sheet = await openMore(page);
    await expect(sheet.getByText(/timing in this file is unclear/i)).toBeVisible();
    await expect(sheet.getByRole("radio", { name: "Time" })).toHaveCount(0);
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
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page.getByRole("group", { name: "Chord now" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Next chord" })).toBeVisible();
  await expect(page.locator('.op-ribbon[data-form="compact"]')).toBeVisible();
  const name = await page.locator(".op-card-now .op-card-name").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(name).toBeGreaterThanOrEqual(56);
  const neck = await box(page, "svg[data-neck]");
  expect(neck.height / 820).toBeGreaterThanOrEqual(0.45);
  await expect(page).toHaveScreenshot("stage.png", SNAPSHOT);
});

test("Stage gives the neck all the room that is left, on one row of transport with Leave Stage in it", async ({ page }) => {
  await openApp(page);
  await show(page, await add(page, CHORDS));
  const normal = await layout(page);
  await page.keyboard.press("f");
  await expect(page.locator(".play[data-stage]")).toBeVisible();
  await expect.poll(async () => (await layout(page)).neck.height, "clearly larger than the neck of the normal view").toBeGreaterThanOrEqual(normal.neck.height + 40);
  await settled(page);
  const stage = await layout(page);
  expect(stage.scroll).toBeLessThanOrEqual(stage.inner);
  // In Stage the shape is 3 to 1: 404 px at 1180 by 820, 49%. The 46 px cap of the strings' spacing does not apply to Stage.
  expect(stage.neck.height / stage.inner).toBeGreaterThanOrEqual(0.48);
  expect(stage.numbers).toBeLessThanOrEqual(stage.transport.top + 1);
  expect(stage.transport.height, "one row").toBeLessThan(100);
  const leave = (await page.getByRole("button", { name: "Leave stand view" }).boundingBox()) ?? { y: 0, height: 0 };
  expect(leave.y).toBeGreaterThanOrEqual(stage.transport.top);
  expect(leave.y + leave.height).toBeLessThanOrEqual(stage.transport.bottom);
  // The title is still the screen's heading, though nobody sees it.
  await expect(page.getByRole("heading", { level: 1, name: "Twelve bars with chords" })).toHaveCount(1);
  expect(await page.getByRole("heading", { level: 1, name: "Twelve bars with chords" }).evaluate((el) => el.getBoundingClientRect().width <= 1)).toBe(true);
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

test("it holds 60 frames a second with the ribbon, the neck and a bend gauge all live", { tag: "@slow" }, async ({ page }) => {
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
  { name: "phone-landscape", width: 844, height: 390, text: 100 },
]) {
  test(`at ${size.width} by ${size.height} with ${size.text}% text nothing runs off the screen`, async ({ page }) => {
    await page.setViewportSize(size);
    await openApp(page);
    await page.addStyleTag({ content: `html { font-size: ${size.text}%; }` });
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
    // The shell's own links do not fit a phone at 200% text (not this screen's): the page is held to the width only where they do.
    if (size.text === 100) expect(over.width).toBeLessThanOrEqual(over.inner);
    await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /^Loop/ })).toBeVisible();
  });
}

test("a transport that docks keeps what has the focus clear of it; one that would cover a third of the window does not dock", async ({ page }) => {
  // 1280 wide, so that at 200% text the screen is still laid out as on a stand (640 across), not as on a phone held upright, where the transport is two short rows in the window.
  await page.setViewportSize({ width: 1280, height: 820 });
  await openApp(page);
  await show(page, await add(page, CHORDS));
  const docked = await page.evaluate(() => {
    const bar = document.querySelector(".play-transport");
    return { position: bar === null ? "" : getComputedStyle(bar).position, height: bar?.getBoundingClientRect().height ?? 0, padding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) };
  });
  expect(docked.position).toBe("sticky");
  expect(docked.padding, "the page scrolls clear of the transport").toBeGreaterThanOrEqual(docked.height - 1);
  // The transport's controls are the density's (DX-02), so it takes 400% text, not 300% as with the 56 px controls, for it to cover a third of the window.
  await page.addStyleTag({ content: "html { font-size: 400%; }" });
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector(".play-transport") as Element).position)).toBe("static");
  // With 400% text the window is short for what a stand holds (WP-57 round 2): the transport stands in the window with the tab and the neck, and docks to nothing.
  const big = await page.evaluate(() => ({ padding: parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0 }));
  expect(big.padding).toBe(0);
});

/** Everything a sounding note draws (disc, rings, bend amount, labels), against the drawing's edge and the regions above and below it. */
const drawn = (page: Page): Promise<{ count: number; top: number; bottom: number; svgTop: number; svgBottom: number; above: number; below: number; ringTop: number }> =>
  page.evaluate(() => {
    const svg = document.querySelector("svg[data-neck]")?.getBoundingClientRect() ?? new DOMRect();
    const parts = ["disc", "ring", "duration", "pulse", "outline", "finger", "bend-amount", "label"];
    const boxes = [...document.querySelectorAll(parts.map((p) => `svg[data-neck] [data-part="${p}"]`).join(","))].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
    const durations = [...document.querySelectorAll('svg[data-neck] [data-part="duration"]')].map((e) => e.getBoundingClientRect().top);
    const above = document.querySelector(".play-neck")?.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
    return {
      count: boxes.length,
      top: Math.min(...boxes.map((b) => b.top)),
      bottom: Math.max(...boxes.map((b) => b.bottom)),
      svgTop: svg.top,
      svgBottom: svg.bottom,
      above,
      below: document.querySelector(".play-transport")?.getBoundingClientRect().top ?? 0,
      ringTop: Math.min(...durations),
    };
  });

for (const [name, piece] of [
  ["with a form grid", RING],
  ["without one", RING_PLAIN],
] as const) {
  for (const stage of [false, true]) {
    test(`a sounding note is never covered or clipped, on the first string or the sixth: ${name}, ${stage ? "Stage" : "normal"}`, async ({ page }) => {
      await openApp(page);
      await show(page, await add(page, piece));
      if (stage) {
        await page.keyboard.press("f");
        await withSession(page, (s) => s.shell.commands.dismissToast());
      }
      expect(await page.locator(".play-form").count(), "the form grid is there when the piece names chords").toBe(!stage && piece === RING ? 1 : 0);
      // Bar 1: a chord with a note on the first string; 2: the sixth; 3: a bend on the first; 4: the first; 5: the sixth with a second note.
      for (const bar of [1, 2, 3, 4, 5]) {
        await withSession(page, (s, b) => s.play.commands.seekBar(b), bar);
        await page.waitForTimeout(150);
        const d = await drawn(page);
        const at = `bar ${String(bar)}`;
        expect(d.count, at).toBeGreaterThan(0);
        expect(d.top, `${at}: not cut off by the drawing's top edge`).toBeGreaterThanOrEqual(d.svgTop - 0.5);
        expect(d.top, `${at}: not covered by the row above`).toBeGreaterThanOrEqual(d.above - 0.5);
        expect(d.bottom, `${at}: not cut off by the drawing's bottom edge`).toBeLessThanOrEqual(d.svgBottom + 0.5);
        expect(d.bottom, `${at}: not covered by the transport`).toBeLessThanOrEqual(d.below + 0.5);
        if (bar === 1 || bar === 4) expect(d.ringTop - d.svgTop, `${at}: a note on the first string is the one close to the top edge`).toBeLessThan(30);
      }
    });
  }
}

/** The sound line of the shell, and a long title with every action beside it, on the real shell round the real piece. */
test.describe("in the shell, with its lines and a long title", () => {
  const LONG = "Comfortably Numb live at Earls Court 1980, remastered take 2";

  async function inShell(page: Page, piece: { name: string; text: string }, options: Record<string, unknown>, playing = false): Promise<void> {
    await openApp(page);
    await show(page, await add(page, piece));
    if (playing) await withSession(page, (s) => s.play.commands.play());
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay(${JSON.stringify(options)}))`);
    await expect(page.locator(".play")).toBeVisible();
    await page.waitForTimeout(200);
  }

  for (const playing of [false, true]) {
    test(`the sound line is showing, ${playing ? "playing" : "paused"}: the neck gives way and the fret numbers stay in view`, async ({ page }) => {
      await inShell(page, RING_PLAIN, { shell: { sound: "locked" } }, playing);
      await expect(page.getByText("Sound is off until you tap.")).toBeVisible();
      const l = await layout(page);
      expect(l.scroll, "the page does not scroll").toBeLessThanOrEqual(l.inner);
      expect(l.numbers, "the fret numbers are above the transport").toBeLessThanOrEqual(l.transport.top + 1);
      expect(l.neck.height, "what the line leaves, and no less than the least a neck is drawn at").toBeGreaterThanOrEqual(280);
      expect(l.transport.bottom).toBeLessThanOrEqual(l.inner + 1);
    });
  }

  // The sound line can come while a piece plays (the browser holds the sound back): it has a place of its own, over the shell's bar, and nothing of Play moves for it.
  for (const size of [
    { width: 1180, height: 820 },
    { width: 1889, height: 1449 },
  ]) {
    test(`the sound line coming moves nothing of Play, at ${size.width} by ${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      const boxes = (): Promise<string[]> =>
        page.evaluate(() =>
          ["svg[data-neck]", ".play-ribbon", ".play-transport", ".play-head", ".play-form"].map((q) => {
            const b = document.querySelector(q)?.getBoundingClientRect();
            return b === undefined ? `${q} absent` : `${q} ${[b.left, b.top, b.width, b.height].map((n) => n.toFixed(1)).join(",")}`;
          }),
        );
      await inShell(page, RING, { shell: { sound: "ready" } }, true);
      const without = await boxes();
      await inShell(page, RING, { shell: { sound: "locked" } }, true);
      await expect(page.getByText("Sound is off until you tap.")).toBeVisible();
      expect(await boxes()).toEqual(without);
      // It lies over the shell's bar, not over the tab, the neck or the transport.
      const line = await page.locator(".shell-sound").boundingBox();
      for (const q of [".play-ribbon", "svg[data-neck]", ".play-transport"]) {
        const b = await page.locator(q).boundingBox();
        expect((line?.y ?? 0) + (line?.height ?? 0), `the sound line is above ${q}`).toBeLessThanOrEqual((b?.y ?? 0) + 1);
      }
      await expect(page.getByRole("button", { name: "Turn sound on" })).toBeVisible();
    });
  }

  test("the sound line and a form grid: the neck is no less than its least, and what is still missing is for the page to scroll", async ({ page }) => {
    await inShell(page, RING, { shell: { sound: "locked" } });
    const l = await layout(page);
    expect(l.neck.height, "the neck is not squeezed below its least").toBeGreaterThanOrEqual(219);
    expect(l.scroll, "at the stand size it all fits at the least").toBeLessThanOrEqual(l.inner);
    expect(l.numbers, "the fret numbers are above the transport").toBeLessThanOrEqual(l.transport.top + 1);
    // A notice of the shell taller than there is room for (the form is under the controls now, so it takes a taller one than it did): the neck is at its least, and scrolling to the end brings the fret numbers clear.
    await page.evaluate(() => {
      const line = document.createElement("p");
      line.className = "shell-notice";
      line.style.height = "340px";
      document.querySelector(".shell-main")?.before(line);
    });
    await expect.poll(async () => (await layout(page)).neck.height, "the neck gives way down to its least").toBeLessThanOrEqual(221);
    const two = await layout(page);
    expect(two.neck.height).toBeGreaterThanOrEqual(219);
    expect(two.scroll, "and the rest is for the page").toBeGreaterThan(two.inner);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const end = await layout(page);
    expect(end.numbers, "scrolled to the end, the fret numbers are above the transport").toBeLessThanOrEqual(end.transport.top + 1);
    expect(end.transport.bottom).toBeLessThanOrEqual(end.inner + 1);
  });

  test("another notice of the shell is given way to as well", async ({ page }) => {
    await inShell(page, RING_PLAIN, { shell: { storageNotice: "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page." } });
    const l = await layout(page);
    expect(l.scroll).toBeLessThanOrEqual(l.inner);
    expect(l.numbers).toBeLessThanOrEqual(l.transport.top + 1);
  });

  test("a title of 60 characters in the info row is shortened, not wrapped: one row, no scrolling, the whole title for a screen reader, and Track and Import notes still there (at the end of the info row, DX-09)", async ({ page }) => {
    // On the slim line (CX-05) a title of 60 characters fits a window of 1180; at 900 it is cut.
    await page.setViewportSize({ width: 900, height: 820 });
    await inShell(page, RING_PLAIN, {
      shell: {},
      names: { title: LONG, artist: "Pink Floyd" },
      play: {
        warningCount: 2,
        tracks: [
          { id: "0", name: "Lead Guitar", label: "Lead Guitar, 6 strings, 100 notes", strings: 6, noteCount: 100, isDefault: true, selected: true, choosable: true },
          { id: "1", name: "Rhythm", label: "Rhythm, 6 strings, 90 notes", strings: 6, noteCount: 90, isDefault: false, selected: false, choosable: true },
        ],
      },
    });
    expect(LONG).toHaveLength(60);
    await expect(page.getByRole("heading", { level: 1, name: LONG })).toBeVisible();
    for (const name of [/^Track: Lead Guitar/, /^Import notes \(2\)/]) await expect(page.getByRole("button", { name })).toBeVisible();
    const h = await page.evaluate(() => {
      const head = document.querySelector(".play-head h1")?.getBoundingClientRect();
      const title = document.querySelector(".play-head h1");
      return {
        height: head?.height ?? 0,
        cut: ((t) => t !== null && t.scrollWidth > t.clientWidth)(document.querySelector(".play-head h1 .play-title-text")),
        text: title?.textContent ?? "",
        scroll: (document.querySelector(".play-first")?.getBoundingClientRect().bottom ?? 0) + (document.querySelector(".play-transport")?.getBoundingClientRect().height ?? 0) + window.scrollY,
        inner: window.innerHeight,
        wide: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      };
    });
    expect(h.height, "the title is one line (the track and the notes may take a line of their own beside the facts)").toBeLessThan(64);
    expect(h.cut, "the title is shortened on screen").toBe(true);
    expect(h.text, "and whole in the page").toBe(LONG);
    expect(h.scroll).toBeLessThanOrEqual(h.inner);
    expect(h.wide).toBe(false);
    await expect(play(page).locator(".play-head")).toHaveScreenshot("long-title.png", SNAPSHOT);
  });

  for (const stage of [false, true]) {
    test(`no text that a box cuts short loses its descenders: the tail of the y in the title, the facts, the form grid${stage ? ", in Stage" : ""}`, async ({ page }) => {
      await inShell(page, RING, { shell: {}, names: { title: LONG, artist: "Pink Floyd" } });
      if (stage) {
        await page.keyboard.press("f");
        await withSession(page, (s) => s.shell.commands.dismissToast());
        await page.waitForTimeout(200);
      }
      expect(await clippedText(page, ".play")).toEqual([]);
    });
  }
});

// ---------------------------------------------------------------------------
// Round four: nothing moves while a piece plays
// ---------------------------------------------------------------------------

/** The boxes of the regions on every animation frame for `ms`, each as the set of different boxes seen. */
const watch = (page: Page, ms: number, selectors: Record<string, string>): Promise<Record<string, string[]>> =>
  page.evaluate(
    ([time, named]) =>
      new Promise<Record<string, string[]>>((resolve) => {
        const seen: Record<string, Set<string>> = Object.fromEntries(Object.keys(named).map((k) => [k, new Set<string>()]));
        const start = performance.now();
        const frame = (): void => {
          for (const [key, selector] of Object.entries(named)) {
            const b = document.querySelector(selector)?.getBoundingClientRect();
            seen[key]?.add(b === undefined ? "absent" : [b.left, b.top, b.width, b.height].map((n) => n.toFixed(2)).join(","));
          }
          if (performance.now() - start < (time as number)) requestAnimationFrame(frame);
          else resolve(Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, [...v]])));
        };
        requestAnimationFrame(frame);
      }),
    [ms, selectors] as const,
  );

const REGIONS = { neck: "svg[data-neck]", ribbon: ".play-ribbon", transport: ".play-transport", head: ".play-head", lens: ".play-lens", form: ".play-form" };

/** Plays from the start for `ms` and says which regions had more than one box. */
async function moved(page: Page, ms: number, regions: Record<string, string> = REGIONS): Promise<Record<string, string[]>> {
  await withSession(page, (s) => s.play.commands.seekBar(1));
  await withSession(page, (s) => s.play.commands.play());
  const seen = await watch(page, ms, regions);
  await withSession(page, (s) => s.play.commands.pause());
  return Object.fromEntries(Object.entries(seen).filter(([, boxes]) => boxes.length > 1));
}

test.describe("nothing around the neck changes while a piece plays", () => {
  test("a whole piece with bends, two bends at once, long chord names and two-digit bars", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1180, height: 820 });
    await openApp(page);
    await show(page, await add(page, TORTURE));
    expect(await moved(page, 13_000)).toEqual({});
  });

  test("in Stage", async ({ page }) => {
    test.setTimeout(60_000);
    await openApp(page);
    await show(page, await add(page, TORTURE));
    await page.keyboard.press("f");
    await withSession(page, (s) => s.shell.commands.dismissToast());
    // Entering Stage is a change of layout, not part of the piece: let the drawing take up its room before watching.
    await settled(page);
    expect(await moved(page, 13_000, { ...REGIONS, stage: ".play-stage-top" })).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Round four: titles, focus, sheets, announcements
// ---------------------------------------------------------------------------

/** What is said in a live region while `act` runs: the text of every region that is not off, once for each change. */
async function said(page: Page, act: () => Promise<void>): Promise<string[]> {
  await page.evaluate(() => {
    const heard: string[] = [];
    (window as unknown as { __heard: string[] }).__heard = heard;
    new MutationObserver((records) => {
      const regions = new Set<Element>();
      for (const r of records) {
        const node = r.target instanceof Element ? r.target : r.target.parentElement;
        const region = node?.closest("[aria-live], [role=status], [role=alert], output");
        if (region === null || region === undefined) continue;
        const live = region.getAttribute("aria-live") ?? (region.getAttribute("role") === "alert" ? "assertive" : "polite");
        if (live !== "off") regions.add(region);
      }
      for (const region of regions) heard.push(`${region.tagName.toLowerCase()}: ${(region.textContent ?? "").trim()}`);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await act();
  await page.waitForTimeout(500);
  return page.evaluate(() => (window as unknown as { __heard: string[] }).__heard.filter((h) => !/^p: $|: $/.test(h)));
}

test.describe("round four", () => {
  test("the speed is said once by the arrow keys (by the shell) and once by its own buttons (by the output)", async ({ page }) => {
    await openFixture(page);
    const keyed = await said(page, () => page.keyboard.press("ArrowDown"));
    expect(keyed.filter((h) => h.startsWith("output")), "the output of the speed stays quiet for a key").toEqual([]);
    expect(keyed, "and the key is said once").toHaveLength(1);
    const clicked = await said(page, () => page.getByRole("button", { name: /Decrease speed/ }).click());
    expect(clicked.filter((h) => h.startsWith("output")), "the buttons are said by the output, once").toHaveLength(1);
    expect(clicked, "and by nothing else").toHaveLength(1);
  });

  test("Time or Step by keyboard: the focus stays on the option that was chosen", async ({ page }) => {
    await openFixture(page);
    await openMore(page);
    await page.getByRole("radio", { name: "Time" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("radio", { name: "Step" })).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("radio", { name: "Time" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Next note" })).toBeVisible();
    await expect(moreButton(page)).toContainText("play by: step");
    await openMore(page);
    await page.getByRole("radio", { name: "Time" }).check();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Pause" }).or(page.getByRole("button", { name: "Play", exact: true }))).toBeVisible();
  });

  test("the track sheet: an arrow key does not choose and close; each of four tracks can be reached, and Enter chooses", async ({ page }) => {
    await openApp(page);
    await show(page, await add(page, FOUR_TRACKS));
    await page.getByRole("button", { name: /^Track:/ }).click();
    const sheet = page.getByRole("dialog", { name: "Track" });
    await expect(sheet).toBeVisible();
    const items = sheet.getByRole("group", { name: "Play this track" }).locator("input, button");
    expect(await items.count()).toBe(4);
    await items.first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(sheet, "an arrow key moves; it does not close the sheet").toBeVisible();
    const chosen = (): Promise<string | undefined> => withSession(page, (s) => s.play.getState().tracks.find((t) => t.selected)?.label);
    expect(await chosen()).toMatch(/^Lead/);
    await items.first().focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
    await expect(items.nth(3)).toBeFocused();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(sheet).toBeHidden();
    expect(await chosen()).toMatch(/^Keys/);
  });

  test("a failed open puts the focus on the first way out that is offered", async ({ page }) => {
    await openFixture(page);
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ play: { status: "loading" } }))`);
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ play: { status: "failed", message: "That file could not be read." } }))`);
    await expect(page.getByRole("alert")).toHaveText("That file could not be read.");
    await expect(page.getByRole("button", { name: /^Open / }).first()).toBeFocused();
  });

  test("Opening is written a moment after its region is there, and once", async ({ page }) => {
    await openFixture(page);
    const records = await page.evaluate(
      `new Promise(async (resolve) => {
        const log = [];
        const t0 = performance.now();
        new MutationObserver((rs) => {
          for (const r of rs) for (const n of r.addedNodes) {
            const el = n instanceof Element ? n : n.parentElement;
            if (el?.matches?.(".play-status") || el?.querySelector?.(".play-status")) log.push(["region", Math.round(performance.now() - t0)]);
            if ((n.textContent ?? "").trim() === "Opening.") log.push(["text", Math.round(performance.now() - t0)]);
          }
        }).observe(document, { subtree: true, childList: true });
        const m = await import("/test/play/support/mount.tsx");
        await m.mountPlay({ play: { status: "loading" } });
        setTimeout(() => resolve(log), 800);
      })`,
    );
    const log = records as [string, number][];
    const region = log.find(([k]) => k === "region")?.[1] ?? Infinity;
    const text = log.filter(([k]) => k === "text");
    expect(text, "said once").toHaveLength(1);
    expect((text[0]?.[1] ?? 0) - region, "a moment after the region").toBeGreaterThanOrEqual(50);
  });

  test("a title that is cut short can be read whole without a mouse, and it never shrinks to nothing", async ({ page }) => {
    const LONG = "Comfortably Numb live at Earls Court 1980, remastered take 2";
    const open = async (): Promise<void> => {
      await openApp(page);
      await show(page, await add(page, RING_PLAIN));
      await page.evaluate(
        `import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ shell: {}, names: { title: ${JSON.stringify(LONG)}, artist: "Pink Floyd" }, play: { warningCount: 2, tracks: [{ id: "0", name: "Lead Guitar", label: "Lead Guitar, 6 strings, 100 notes", strings: 6, noteCount: 100, isDefault: true, selected: true, choosable: true }, { id: "1", name: "Rhythm", label: "Rhythm, 6 strings, 90 notes", strings: 6, noteCount: 90, isDefault: false, selected: false, choosable: true }] } }))`,
      );
      await expect(page.locator(".play-head")).toBeVisible();
    };
    for (const [name, size, text] of [
      ["844x390", { width: 844, height: 390 }, 100],
      ["1180x820 at 150% text", { width: 1180, height: 820 }, 150],
      ["1180x820 at 200% text", { width: 1180, height: 820 }, 200],
    ] as const) {
      await page.setViewportSize(size);
      await open();
      if (text !== 100) await page.addStyleTag({ content: `html { font-size: ${String(text)}%; }` });
      await page.waitForTimeout(300);
      const m = await page.evaluate(() => ({
        width: document.querySelector(".play-head h1")?.getBoundingClientRect().width ?? 0,
        sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      }));
      expect(m.width, `${name}: the title keeps a real width`).toBeGreaterThanOrEqual(120);
      expect(m.sideways, `${name}: the page does not scroll sideways`).toBe(false);
    }
    // Where it is cut short, a control shows the whole of it, over the page, not in it. A fresh page, so the text is at 100% again: going to the library is only a change of hash, and keeps the enlarged text.
    await page.setViewportSize({ width: 900, height: 820 });
    await page.goto("about:blank");
    await open();
    const before = await page.evaluate(() => document.querySelector("svg[data-neck]")?.getBoundingClientRect().top ?? 0);
    const toggle = page.locator(".play-head h1 button");
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator(".play-title-full")).toHaveText(LONG);
    await expect(page.locator(".play-title-full")).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("heading", { level: 1 }), "the title is in the heading once, not twice").toHaveAccessibleName(LONG);
    expect(await page.evaluate(() => document.querySelector("svg[data-neck]")?.getBoundingClientRect().top ?? 0), "nothing moves for it").toBe(before);
    await page.keyboard.press("Escape");
    await expect(page.locator(".play-title-full")).toHaveCount(0);
    await expect(toggle).toBeFocused();
  });
});

// ---------------------------------------------------------------------------
// Round four, item ten: the neck keeps the shape of a fretboard
// ---------------------------------------------------------------------------

/** Waits until the drawing of the neck has taken up its room (entering Stage or resizing is a change of layout, not part of a piece). */
async function settled(page: Page): Promise<void> {
  const height = (): Promise<number> => page.evaluate(() => document.querySelector("svg[data-neck]")?.getBoundingClientRect().height ?? 0);
  await expect
    .poll(async () => {
      const a = await height();
      await page.waitForTimeout(250);
      return a > 0 && a === (await height());
    })
    .toBe(true);
}

/** The drawing of the neck and the rest of the screen, in the window. */
async function shapeOf(page: Page, strings = 6): Promise<{ ratio: number; perFret: number; neck: { top: number; height: number; width: number }; lensBottom: number | null; transportTop: number; transportBottom: number; inner: number }> {
  return page.evaluate((strings) => {
    const box = (q: string): DOMRect | undefined => document.querySelector(q)?.getBoundingClientRect();
    const neck = box("svg[data-neck]");
    if (neck === undefined) throw new Error("no neck");
    // The lens row is in the info row over the tab (DX-09): the neck is right under the tab.
    const lens = box(".play-top");
    // The whole length of the drawing along, open column included (04 section 3, "or the edge of the drawing"); the outer strings across: the drawing less the fret numbers (44) and the padding over the strings (20). In the pixels of a window at the UI scale 1.
    const scale = Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1;
    return {
      ratio: neck.width / (neck.height - 64 * scale),
      // The camera's 10 frets and the two ends of the drawing as a fret each, against the strings' spacing (04 section 3, "Shape").
      perFret: neck.width / 12 / ((neck.height - 64 * scale) / strings),
      neck: { top: neck.top, height: neck.height, width: neck.width },
      lensBottom: lens === undefined ? null : lens.bottom,
      transportTop: box(".play-transport")?.top ?? 0,
      transportBottom: box(".play-transport")?.bottom ?? 0,
      inner: window.innerHeight,
    };
  }, strings);
}

test.describe("the neck keeps the shape of a fretboard: at least 4 times as long as high, in Stage 3 times", () => {
  const SIZES = [
    { width: 1180, height: 820 },
    { width: 1889, height: 1449 },
  ] as const;
  for (const size of SIZES) {
    for (const fixture of ["blues-12bar-bm", "seven-string"]) {
      for (const stage of [false, true]) {
        test(`${fixture} at ${String(size.width)}x${String(size.height)}${stage ? " in Stage" : ""}`, async ({ page }) => {
          await page.setViewportSize(size);
          await openFixture(page, fixture);
          if (stage) {
            await page.keyboard.press("f");
            await withSession(page, (s) => s.shell.commands.dismissToast());
          }
          await settled(page);
          const s = await shapeOf(page, fixture === "seven-string" ? 7 : 6);
          // Where the markers would get too small, their size wins: the least height is the strings 26 px apart (CX-03), times the UI scale.
          const scale = await page.evaluate(() => Number.parseFloat(document.documentElement.style.getPropertyValue("--op-s")) || 1);
          const least = (fixture === "seven-string" ? 26 * 7 + 64 : 26 * 6 + 64) * scale;
          if (s.neck.height > least + 1) expect(s.ratio, "the board is long enough for its height").toBeGreaterThanOrEqual(stage ? 3 : 4);
          // In Stage each fret is still long enough for the strings' spacing; in Play the 4 to 1 of the whole board is the rule for any number of frets (J82), so the per-fret measure is not asked there.
          if (stage && s.neck.height > least + 1) expect(s.perFret, "each fret is long enough for the strings' spacing").toBeGreaterThanOrEqual(1.5);
          if (s.neck.height <= least + 1) expect(s.neck.height).toBeGreaterThanOrEqual(least);
          // And no flatter than the rule asks: the neck is as high as the shape allows, unless the room under it is used up, it is at its least or, in Play, the
          // strings are at their most, 46 x S apart. J82: "strings at most 46 x S, leftover height blank" is the cap that leaves a long board flatter than 4 to 1
          // (measured 2026-12-22: 4.16 at 1180x820, 4.74 at 1440x900, 4.28 at 1889x1449, 5.31 at 2560x1440, 4.54 for seven strings at 2560x1440, each at 46 x S).
          const neckBottom = s.neck.top + s.neck.height;
          const spacing = (s.neck.height - 64 * scale) / (fixture === "seven-string" ? 7 : 6);
          const most = !stage && spacing >= 46 * scale - 0.5;
          expect(s.ratio <= (stage ? 3 : 4) + 0.06 || (stage && s.perFret <= 1.5 + 0.03) || s.transportTop - neckBottom <= 12 || s.neck.height <= least + 1 || most, `no flatter than the rule: ${JSON.stringify({ ...s, spacing })}`).toBe(true);
          // The transport stays at the foot of the window: in Stage, and in Play too, where what is left of the height stands between the neck and the controls (DX-09).
          expect(Math.abs(s.transportBottom - s.inner), "the transport is at the bottom of the window").toBeLessThanOrEqual(2);
          if (!stage && s.lensBottom !== null) expect(s.neck.top - s.lensBottom, "the neck is right under the tab").toBeLessThanOrEqual(12);
          if (!stage) expect(s.neck.height, "the strings at most 46 apart").toBeLessThanOrEqual(((fixture === "seven-string" ? 46 * 7 : 46 * 6) + 64) * scale + 1);
        });
      }
    }
  }

  test("1889 by 1449: the owner's window, in Play", async ({ page }) => {
    await page.setViewportSize({ width: 1889, height: 1449 });
    await openApp(page);
    await show(page, await add(page, CHORDS));
    await withSession(page, (s) => s.play.commands.seekBar(6));
    await expect(play(page)).toHaveScreenshot("large.png", SNAPSHOT);
  });

  for (const size of [{ width: 1889, height: 1449 }] as const) {
    test(`one height for the whole piece when the camera goes from the open strings to the 15th fret, at ${String(size.width)}x${String(size.height)}, in Play and in Stage`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(size);
      await openApp(page);
      await show(page, await add(page, SWEEP));
      expect(await moved(page, 13_000)).toEqual({});
      await page.keyboard.press("f");
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await settled(page);
      expect(await moved(page, 13_000, { ...REGIONS, stage: ".play-stage-top" })).toEqual({});
    });
  }
});

// ---------------------------------------------------------------------------
// Nothing open: the Library is the screen
// ---------------------------------------------------------------------------

test.describe("with nothing open the Library is listed on the screen", () => {
  const row = (n: number, kind: "song" | "progression" | "exercise", title: string, artist: string | null, lastPlayed: string | null): Record<string, unknown> => ({
    id: `item-${String(n).padStart(2, "0")}`,
    kind,
    title,
    artist,
    source: kind === "song" ? "Guitar Pro" : kind === "progression" ? "Progression" : "Exercise",
    bestBpm: n % 3 === 0 ? 80 + n : null,
    lastPlayed,
    warning: n % 7 === 0,
  });
  const ONE = [row(1, "song", "Twelve bars with chords", "Anon", "2026-12-20")];
  const TWENTY = [
    ...Array.from({ length: 14 }, (_, i) => row(20 - i, "song", `Song number ${String(i + 1)} with a rather long title that has to wrap`, i % 2 === 0 ? `Artist ${String(i + 1)}` : null, i < 9 ? `2026-12-${String(20 - i).padStart(2, "0")}` : null)),
    ...Array.from({ length: 4 }, (_, i) => row(6 - i, "progression", `Progression ${String(i + 1)}: I IV V`, null, null)),
    ...Array.from({ length: 2 }, (_, i) => row(2 - i, "exercise", `Pick and hammer ${String(i + 1)}`, null, i === 0 ? "2026-12-15" : null)),
  ];

  async function mount(page: Page, rows: Record<string, unknown>[]): Promise<void> {
    await openApp(page);
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay(${JSON.stringify({ play: { status: "empty", nowPlaying: null }, library: { status: "ready", rows, total: rows.length } })}))`);
    await expect(page.getByRole("heading", { level: 1, name: "Play" })).toBeVisible();
  }

  for (const [name, size] of [
    ["1180x820", { width: 1180, height: 820 }],
    ["390x844", { width: 390, height: 844 }],
  ] as const) {
    test(`one song, and twenty items, at ${name}: every button is as large as the density asks, nothing runs off, and a picture`, async ({ page }) => {
      await page.setViewportSize(size);
      for (const [label, rows] of [["one", ONE], ["twenty", TWENTY]] as const) {
        await mount(page, rows);
        // 44 px each way on touch; with a mouse 32 px tall and as wide as the words (6.1 rule 6, DX-02).
        const least = await leastTarget(page);
        const small = await page
          .locator(".play button")
          .evaluateAll((els, [across, down]) => els.map((el) => el.getBoundingClientRect()).filter((b) => b.width > 0 && (b.height < (down ?? 0) || b.width < (across ?? 0))).length, [least.across, least.down]);
        expect(small, `${label}: buttons smaller than the density asks`).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${label}: no sideways scroll`).toBe(true);
        await expect(play(page)).toHaveScreenshot(`library-${label}-${name}.png`, SNAPSHOT);
      }
    });
  }

  test("an empty Library at 390x844 is one line, the file button and nothing else", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mount(page, []);
    await expect(page.getByText("A tab scrolls past while the neck shows where your fingers go.")).toBeVisible();
    await expect(play(page)).toHaveScreenshot("library-empty-390x844.png", SNAPSHOT);
  });
});

// ---------------------------------------------------------------------------
// UX step 5: the loop on the tab, and what must hold while it is set
// ---------------------------------------------------------------------------

test.describe("a loop is set on a real song", () => {
  test("it holds 60 frames a second while the loop plays, with its two ends and the fade drawn", { tag: "@slow" }, async ({ page }) => {
    await openApp(page);
    await show(page, await add(page, SONG));
    await withSession(page, (s) => s.play.commands.setLoopBars(2, 5));
    await withSession(page, (s) => s.play.commands.backToStart());
    await withSession(page, (s) => s.play.commands.play());
    await expect(page.locator('[data-part="loop-fade"]').first()).toBeAttached();
    const result = await page.evaluate(
      () =>
        new Promise<{ fps: number; longest: number }>((resolve) => {
          const times: number[] = [];
          const step = (at: number): void => {
            times.push(at);
            if (at - (times[0] ?? at) < 4000) requestAnimationFrame(step);
            else {
              const gaps = times.slice(1).map((t, i) => t - (times[i] ?? t));
              resolve({ fps: (1000 * gaps.length) / gaps.reduce((a, b) => a + b, 0), longest: Math.max(...gaps) });
            }
          };
          requestAnimationFrame(step);
        }),
    );
    await withSession(page, (s) => s.play.commands.pause());
    expect(result.fps).toBeGreaterThan(58);
    expect(result.longest).toBeLessThan(50);
  });

  test("nothing around the neck moves or changes size while it plays, when a loop is set, moved by its ends or cleared", async ({ page }) => {
    await openApp(page);
    await show(page, await add(page, SONG));
    await withSession(page, (s) => s.play.commands.seekBar(6));
    await withSession(page, (s) => s.play.commands.play());
    const regions = (): Promise<number[][]> =>
      page.evaluate(() =>
        [".play-head", ".op-ribbon", ".play-form", ".play-lens", "svg[data-neck]", ".play-transport", ".play-speed", ".play-loop"].map((selector) => {
          const b = document.querySelector(selector)?.getBoundingClientRect();
          // In the page, not the window: the test brings the loop field clear of the docked row before it presses it.
          return [b?.x ?? 0, (b?.y ?? 0) + window.scrollY, b?.width ?? 0, b?.height ?? 0].map(Math.round);
        }),
      );
    const before = await regions();
    await loopField(page).click();
    await page.getByRole("button", { name: "4 bars" }).click();
    await page.waitForTimeout(300);
    expect(await regions(), "a loop is set").toEqual(before);
    const end = page.getByRole("slider", { name: "Loop end", exact: true });
    await end.focus();
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(300);
    expect(await regions(), "an end is moved").toEqual(before);
    await page.getByRole("button", { name: "Clear loop" }).click();
    await page.waitForTimeout(300);
    expect(await regions(), "the loop is cleared").toEqual(before);
    expect((await layout(page)).scroll).toBeLessThanOrEqual((await layout(page)).inner);
    await withSession(page, (s) => s.play.commands.pause());
  });

  test("the neck is at least 38% of the window at 1180 by 820, the same with a loop set, with the groups in one row", async ({ page }) => {
    await openApp(page);
    await show(page, await add(page, CHORDS));
    const without = await layout(page);
    await withSession(page, (s) => s.play.commands.setLoopBars(2, 3));
    const l = await layout(page);
    expect(l.neck.height / l.inner).toBeGreaterThanOrEqual(0.38);
    expect(l.neck.height).toBe(without.neck.height);
    expect(l.scroll).toBeLessThanOrEqual(l.inner);
    // One row: Play, back, the speed, the loop, More and Stand view are all at the foot of the window.
    const tops = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".play-transport > *")].filter((el) => el.getBoundingClientRect().height > 0 && !el.matches(".play-middle")).map((el) => Math.round(el.getBoundingClientRect().bottom)),
    );
    expect(new Set(tops).size, "the transport is one row").toBe(1);
  });
});

test.describe("the import notes beside the finger legend on a desk", () => {
  const REPORT = {
    status: "done",
    report: {
      format: "alphatex",
      tracks: [],
      defaultTrackId: "0",
      confidence: { sequence: 1, timing: 0.9, articulation: 0.6 },
      issues: [1, 2, 3, 4, 5].map((i) => ({ severity: "warn", code: `w${String(i)}`, message: `The whammy bar was left out here, number ${String(i)}.` })),
    },
    failure: null,
    message: null,
    tracks: [],
  };

  // 1214 by 906 is where it was seen on the owner's screen; the others are the wide sizes (1400 and over), which had the column beside the tab. There is none now (DX-09):
  // the legend is in the info row over the tab, and the notes are one button at the end of it.
  for (const size of [
    { width: 1400, height: 820 },
    { width: 1440, height: 900 },
    { width: 1889, height: 1449 },
  ]) {
    test(`at ${String(size.width)} by ${String(size.height)} the legend and the notes are not over one another, the notes are in the window, and they are there to be read`, async ({ page }) => {
      await page.setViewportSize(size);
      await openApp(page);
      await show(page, await add(page, SONG));
      await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ shell: {}, play: { warningCount: 5, report: ${JSON.stringify(REPORT)} } }))`);
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await page.waitForTimeout(300);
      await expect(page.locator(".play-inspector")).toHaveCount(0);
      const button = page.getByRole("button", { name: "Import notes (5)" });
      const parts = await page.evaluate(() => {
        const rect = (q: string): { top: number; bottom: number; left: number; right: number } | null => {
          const b = document.querySelector(q)?.getBoundingClientRect();
          return b === undefined ? null : { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
        };
        const lens = document.querySelector(".play-info .play-lens");
        // What the lens holds must lie within it: its last line is not drawn past its bottom.
        const held = [...(lens?.querySelectorAll("*") ?? [])].map((el) => el.getBoundingClientRect().bottom);
        return {
          legend: rect(".play-info .play-lens-aside"),
          notes: rect(".play-info .play-head-actions"),
          inner: { width: window.innerWidth, height: window.innerHeight },
          overflow: lens === null ? 0 : Math.round(Math.max(...held) - lens.getBoundingClientRect().bottom),
        };
      });
      if (parts.notes === null || parts.legend === null) throw new Error("the info row or the notes are not drawn");
      expect(parts.overflow, "nothing of the lens is drawn past its box").toBeLessThanOrEqual(1);
      // The notes are at the end of the info row, in the window (one press away), and not over the legend.
      const apart = parts.notes.left >= parts.legend.right - 1 || parts.notes.right <= parts.legend.left + 1 || parts.notes.top >= parts.legend.bottom - 1 || parts.notes.bottom <= parts.legend.top + 1;
      expect(apart, `the legend and the notes do not overlap: ${JSON.stringify(parts)}`).toBe(true);
      expect(parts.notes.bottom, "the notes are in the window").toBeLessThanOrEqual(parts.inner.height);
      expect(parts.notes.right).toBeLessThanOrEqual(parts.inner.width);
      // The button opens them, and the last note can be reached.
      await button.click();
      const sheet = page.getByRole("dialog", { name: "Import notes" });
      await sheet.getByText("The whammy bar was left out here, number 5.").scrollIntoViewIfNeeded();
      await expect(sheet.getByText("The whammy bar was left out here, number 5.")).toBeVisible();
    });
  }
});

test("in a window 1889 wide every caption and second line of the transport is at least 14 px, the control text with a mouse", async ({ page }) => {
  await page.setViewportSize({ width: 1889, height: 1449 });
  await openApp(page);
  await show(page, await add(page, SONG));
  await withSession(page, (s) => s.play.commands.setLoopBars(2, 3));
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".play-transport *")]
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim() !== "") && el.checkVisibility())
      .map((el) => ({ text: (el.textContent ?? "").trim().slice(0, 24), size: parseFloat(getComputedStyle(el).fontSize) }))
      // Chrome has one size on every window (DX-01): 14 px with a mouse (DX-02).
      .filter((c) => c.size < 13.95)
      .map((c) => `${c.text}: ${c.size}px`),
  );
  expect(small).toEqual([]);
});

// ---------------------------------------------------------------------------
// Accessibility review of steps 3 and 5: the Play findings
// ---------------------------------------------------------------------------

test.describe("accessibility: Play", () => {
  test("Stand view pressed in More closes it, and leaving stand view does not open More again", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openFixture(page);
    const sheet = await openMore(page);
    await sheet.getByRole("button", { name: "Stand view" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(async () => withSession(page, (s) => s.play.getState().stage)).toBe(true);
    await page.getByRole("button", { name: "Leave stand view" }).first().click();
    await expect.poll(async () => withSession(page, (s) => s.play.getState().stage)).toBe(false);
    await page.waitForTimeout(300);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("on a phone More holds the two boxes and the lengths, with or without a loop, and setting one closes it; in the row's layout it has neither", async ({ page }) => {
    await openFixture(page);
    const wide = await openMore(page);
    await expect(wide.getByRole("textbox", { name: /^Loop bars/ })).toHaveCount(0);
    await expect(wide.getByRole("button", { name: /loop|bars?$/i })).toHaveCount(0);
    await page.keyboard.press("Escape");

    await page.setViewportSize({ width: 844, height: 390 });
    let sheet = await openMore(page);
    await expect(sheet.getByRole("textbox", { name: "Loop bars from" })).toHaveValue("1");
    await sheet.getByRole("textbox", { name: "Loop bars from" }).fill("2");
    await sheet.getByRole("textbox", { name: "Loop bars to" }).fill("5");
    await sheet.getByRole("button", { name: "Loop", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect((await transport(page))?.loop).toMatchObject({ fromBar: 2, toBar: 5 });
    await expect(moreButton(page)).toBeFocused();
    sheet = await openMore(page);
    await expect(sheet.getByRole("textbox", { name: "Loop bars to" })).toHaveValue("5");
    await expect(sheet.getByRole("button", { name: "4 bars" })).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "8 bars" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect((await transport(page))?.loop).toMatchObject({ fromBar: 2, toBar: 9 });
  });

  test("Play by stays in the tree while playing, aria-disabled with its reason shown, and does nothing", async ({ page }) => {
    await openFixture(page);
    await withSession(page, (s) => s.play.commands.play());
    const sheet = await openMore(page);
    const step = sheet.getByRole("radio", { name: "Step" });
    await expect(step).toHaveAttribute("aria-disabled", "true");
    await expect(sheet.getByText("Pause to change this")).toBeVisible();
    // A forced click does not wait for the sheet to have slid in, and until then the radio is off the window.
    await sheet.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await step.click({ force: true });
    expect((await transport(page))?.clockMode).toBe("metric");
    await page.keyboard.press("Escape");
    await withSession(page, (s) => s.play.commands.pause());
    const again = await openMore(page);
    await expect(again.getByText("Pause to change this")).toHaveCount(0);
    await expect(again.getByRole("radio", { name: "Step" })).not.toHaveAttribute("aria-disabled", "true");
  });

  test("the track button is never inert while playing: it opens the list, and the piece goes on (UX-13b)", async ({ page }) => {
    await openApp(page);
    await show(page, await add(page, FOUR_TRACKS));
    // A short piece would end and stop: it goes round.
    await withSession(page, (s) => s.play.commands.loopCurrentBar());
    await withSession(page, (s) => s.play.commands.play());
    const track = page.getByRole("button", { name: /^Track:/ });
    await expect(track).not.toHaveAttribute("aria-disabled", "true");
    await expect(track).not.toHaveAccessibleDescription("Pause to change this");
    await track.click();
    await expect(page.getByRole("dialog", { name: "Track" })).toBeVisible();
    expect(await withSession(page, (s) => s.play.getState().transport?.playing)).toBe(true);
  });

  test("playing and pausing are said once each through the status region, and not while it plays", async ({ page }) => {
    await openFixture(page);
    await page.evaluate(() => {
      const region = document.querySelector(".play-status");
      const w = window as unknown as { __said: string[] };
      w.__said = [];
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if ((n.textContent ?? "").trim() !== "") w.__said.push((n.textContent ?? "").trim());
      }).observe(region as Element, { subtree: true, childList: true, characterData: true });
    });
    const said = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
    await withSession(page, (s) => s.play.commands.play());
    await page.waitForTimeout(2500);
    expect(await said()).toEqual(["Playing"]);
    await withSession(page, (s) => s.play.commands.pause());
    await page.waitForTimeout(500);
    expect(await said()).toEqual(["Playing", "Paused"]);
  });

  test("the loop is said when it is set, moved and cleared", async ({ page }) => {
    await openFixture(page);
    await page.evaluate(() => {
      const region = document.querySelector(".play-status");
      const w = window as unknown as { __said: string[] };
      w.__said = [];
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if ((n.textContent ?? "").trim() !== "") w.__said.push((n.textContent ?? "").trim());
      }).observe(region as Element, { subtree: true, childList: true, characterData: true });
    });
    await withSession(page, (s) => s.play.commands.seekBar(2));
    await withSession(page, (s) => s.play.commands.setLoopBars(2, 4));
    await page.waitForTimeout(200);
    await withSession(page, (s) => s.play.commands.clearLoop());
    await page.waitForTimeout(200);
    const said = await page.evaluate(() => (window as unknown as { __said: string[] }).__said);
    expect(said).toEqual(["Loop bars 2 to 4", "Loop cleared"]);
  });
});

test.describe("a long list of import notes, with no column to hold it (DX-09)", () => {
  const REPORT = {
    status: "done",
    report: {
      format: "alphatex",
      tracks: [],
      defaultTrackId: "0",
      confidence: { sequence: 1, timing: 0.9, articulation: 0.6 },
      issues: Array.from({ length: 12 }, (_, i) => ({ severity: "warn", code: `w${String(i)}`, message: `The whammy bar was left out here, number ${String(i + 1)}.` })),
    },
    failure: null,
    message: null,
    tracks: [],
  };

  test("at 1440 by 900 twelve notes are one button under the controls, which opens them all to be read, and nothing around the neck moves", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openApp(page);
    await show(page, await add(page, SONG));
    await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ shell: {}, play: { warningCount: 12, report: ${JSON.stringify(REPORT)} } }))`);
    await withSession(page, (s) => s.shell.commands.dismissToast());
    await page.waitForTimeout(300);
    const l = await layout(page);
    expect(l.neck.height / l.inner, "the neck keeps its share").toBeGreaterThanOrEqual(0.38);
    const tops = (): Promise<number[]> => page.evaluate(() => [".op-ribbon", "svg[data-neck]", ".play-transport"].map((q) => Math.round(document.querySelector(q)?.getBoundingClientRect().top ?? 0)));
    const before = await tops();
    // The column that held the list, with its "more below" at its foot, is gone (DX-09): the list is read in its sheet, which scrolls.
    await page.getByRole("button", { name: "Import notes (12)" }).click();
    const sheet = page.getByRole("dialog", { name: "Import notes" });
    const last = sheet.getByText("The whammy bar was left out here, number 12.");
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await tops(), "nothing around the neck moved").toEqual(before);
  });
});

test.describe("the import notes under 1400 px, where there is no column", () => {
  const REPORT = {
    status: "done",
    report: {
      format: "alphatex",
      tracks: [],
      defaultTrackId: "0",
      confidence: { sequence: 1, timing: 0.9, articulation: 0.6 },
      issues: [1, 2, 3, 4, 5].map((i) => ({ severity: "warn", code: `w${String(i)}`, message: `The whammy bar was left out here, number ${String(i)}.` })),
    },
    failure: null,
    message: null,
    tracks: [],
  };

  for (const size of [
    { width: 1280, height: 800 },
    { width: 1300, height: 900 },
    { width: 1349, height: 1007 },
  ]) {
    test(`at ${String(size.width)} by ${String(size.height)} the notes are one button at the end of the info row, over the tab and in the window, and it opens them to be read`, async ({ page }) => {
      await page.setViewportSize(size);
      await openApp(page);
      await show(page, await add(page, SONG));
      await page.evaluate(`import("/test/play/support/mount.tsx").then((m) => m.mountPlay({ shell: {}, play: { warningCount: 5, report: ${JSON.stringify(REPORT)} } }))`);
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await page.waitForTimeout(300);
      await expect(page.locator(".play-inspector")).toHaveCount(0);
      const button = page.getByRole("button", { name: "Import notes (5)" });
      await expect(button).toBeVisible();
      // One press away with no scroll (DX-09): in the info row, over the tab, inside the window.
      await expect(page.locator(".play-info").getByRole("button", { name: "Import notes (5)" })).toBeVisible();
      const [tab, notes] = await Promise.all([page.locator(".op-ribbon").boundingBox(), button.boundingBox()]);
      expect((notes?.y ?? 0) + (notes?.height ?? 0), "over the tab").toBeLessThanOrEqual((tab?.y ?? 0) + 1);
      expect(await page.evaluate(() => window.scrollY), "the page is not scrolled").toBe(0);
      await button.click();
      await expect(page.getByText("The whammy bar was left out here, number 5.")).toBeVisible();
    });
  }
});

/** A file named slow.atex is read only when the test lets it through, as a long PDF would be: its worker's message is held. */
function holdSlowFiles(): void {
  const post = Worker.prototype.postMessage;
  const held: (() => void)[] = [];
  Object.assign(window, { readSlowFiles: () => held.splice(0).forEach((send) => send()) });
  Worker.prototype.postMessage = function (this: Worker, ...args: unknown[]): void {
    const send = (): void => void Reflect.apply(post, this, args);
    if ((args[0] as { filename?: string }).filename === "slow.atex") held.push(send);
    else send();
  };
}

test("a file chosen in Play is opened only if the player has not moved on while it was read; it is added either way", async ({ page }) => {
  await page.addInitScript(holdSlowFiles);
  await openApp(page, { demo: true, hash: "#/play" });
  const choose = (name: string, title: string) =>
    page.locator('input[type="file"]').setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(SONG.text.replace(/\\title "[^"]*"/, `\\title "${title}"`)) });
  await choose("slow.atex", "Read slowly");
  await expect(page.getByText("Reading the file.")).toBeVisible();
  await page.getByRole("button", { name: "Try the demo blues" }).click();
  await expect(page.locator(".play")).not.toHaveClass(/play-idle/);
  await page.evaluate(() => void (location.hash = "#/practice"));
  await expect(page.locator(".play")).toHaveCount(0);
  await page.evaluate("window.readSlowFiles()");
  await expect(page.getByText("Added Read slowly to your Library")).toBeVisible();
  await expect(page).toHaveURL(/#\/practice$/);
  expect(await withSession(page, (s) => s.play.getState().nowPlaying?.title)).not.toBe("Read slowly");

  // A player who waits gets the file opened, also under StrictMode, which mounts the list twice.
  await page.evaluate(() => void (location.hash = "#/play"));
  await withSession(page, (s) => s.library.commands.deleteItem(s.library.getState().demo.id));
  await choose("next.atex", "Read at once");
  await expect(page.getByRole("heading", { level: 1, name: "Read at once" })).toBeVisible();
});

// ---------------------------------------------------------------------------
// Going to a bar: the bar field and the song map
// ---------------------------------------------------------------------------

test.describe("going to a bar", () => {
  /** Sixty bars of a track that comes in at bar 31 and rests from bar 45 to bar 49. */
  const LATE_SOLO = {
    name: "late-solo",
    text: `\\title "Late solo"\n\\tempo 120\n\\track "Solo"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n${Array.from({ length: 60 }, (_, i) => (i < 30 || (i >= 44 && i < 49) ? "r.1" : "7.2.4 9.3.4 7.3.4 9.4.4")).join(" | ")}\n`,
  };
  const openSolo = async (page: Page): Promise<void> => {
    await openApp(page);
    await show(page, await add(page, LATE_SOLO));
  };
  const bar = async (page: Page): Promise<number> => (await transport(page))?.bar ?? 0;
  const field = (page: Page) => page.getByRole("button", { name: /^Bar \d+ of 60$/ });
  const box$ = (page: Page) => page.getByRole("textbox", { name: "Go to bar" });
  const map = (page: Page) => page.getByRole("slider", { name: "Song map" });

  test("a number typed in the bar field and Enter goes there; a wrong one says so and stays; its keys are its own; Escape and a press outside close", async ({ page }) => {
    await openSolo(page);
    await expect(field(page)).toHaveAccessibleName("Bar 31 of 60");
    const width = (await field(page).boundingBox())?.width;
    await field(page).click();
    await expect(box$(page)).toBeFocused();
    await expect(box$(page)).toHaveValue("31");
    expect(await box$(page).evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 2]);
    await expect(box$(page)).toHaveAttribute("inputmode", "numeric");
    await page.keyboard.type("56");
    await page.keyboard.press("Enter");
    await expect.poll(() => bar(page)).toBe(56);
    await expect(box$(page)).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    expect((await field(page).boundingBox())?.width, "as wide at every bar").toBe(width);

    await field(page).click();
    for (const wrong of ["0", "61", "5.5", "-3", "abc", ""]) {
      await box$(page).fill(wrong);
      await page.keyboard.press("Enter");
      await expect(box$(page), wrong).toHaveAccessibleDescription("Type a bar from 1 to 60");
      await expect(box$(page)).toHaveAttribute("aria-invalid", "true");
      expect(await bar(page), wrong).toBe(56);
    }
    // Space, L, F and the arrows are typing here, not the app's keys.
    await box$(page).fill("");
    await page.keyboard.type(" lf");
    for (const key of ["ArrowLeft", "ArrowUp", "ArrowDown"]) await page.keyboard.press(key);
    expect(await transport(page)).toMatchObject({ playing: false, speed: 1, loop: null });
    await expect(page.locator(".play[data-stage]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(box$(page)).toHaveCount(0);
    await expect(field(page)).toBeFocused();
    await field(page).click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(box$(page)).toHaveCount(0);
    expect(await bar(page)).toBe(56);
  });

  test("the steps go a bar at a time and stop at the ends; First note goes there while it plays on, and is only there for a late track", async ({ page }) => {
    await openSolo(page);
    const [before, after] = [page.getByRole("button", { name: "Previous bar" }), page.getByRole("button", { name: "Next bar" })];
    await before.click();
    await expect.poll(() => bar(page)).toBe(30);
    await after.click();
    await expect.poll(() => bar(page)).toBe(31);
    await withSession(page, (s) => s.play.commands.seekBar(1));
    await expect(before).toHaveAttribute("aria-disabled", "true");
    await withSession(page, (s) => s.play.commands.seekBar(60));
    await expect(after).toHaveAttribute("aria-disabled", "true");
    await withSession(page, (s) => s.play.commands.seekBar(52));
    await withSession(page, (s) => s.play.commands.play());
    await field(page).click();
    await page.getByRole("button", { name: "First note, bar 31" }).click();
    await expect.poll(() => bar(page)).toBeLessThan(40);
    expect((await transport(page))?.playing).toBe(true);
    await expect(field(page)).toBeFocused();
    await withSession(page, (s) => s.play.commands.pause());

    await show(page, await add(page, CHORDS));
    await page.getByRole("button", { name: "Bar 1 of 12" }).click();
    await expect(box$(page)).toBeFocused();
    await expect(page.getByRole("button", { name: /^First note/ })).toHaveCount(0);
  });

  test("the song map: a press goes to the bar, a drag goes once when it is let go, Escape goes nowhere, and the loop is drawn over its bars", async ({ page }) => {
    await openSolo(page);
    const b = (await map(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    expect(b.height).toBeGreaterThanOrEqual(24);
    const x = (n: number): number => b.x + ((n - 0.5) / 60) * b.width;
    const cut = (): Promise<number> => withSession(page, (s) => s.play.frame.get()?.cut ?? 0);
    await page.mouse.click(x(40), b.y + 12);
    await expect.poll(() => bar(page)).toBe(40);

    const seeks = await cut();
    await page.mouse.move(x(10), b.y + 12);
    await page.mouse.down();
    // Off the strip upward, held: it still counts.
    await page.mouse.move(x(50), b.y - 200, { steps: 8 });
    await expect(page.locator(".play-map-label")).toHaveText("Bar 50");
    expect(await bar(page), "not before it is let go").toBe(40);
    await page.mouse.up();
    await expect.poll(() => bar(page)).toBe(50);
    expect(await cut(), "it went once").toBe(seeks + 1);

    await page.mouse.move(x(5), b.y + 12);
    await page.mouse.down();
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect(await bar(page)).toBe(50);
    expect(await cut()).toBe(seeks + 1);

    await withSession(page, (s) => s.play.commands.setLoopBars(33, 36));
    const loop = (await page.locator('[data-part="map-loop"]').boundingBox()) ?? { x: 0, width: 0 };
    expect(Math.abs(loop.x - (b.x + (32 / 60) * b.width))).toBeLessThan(1);
    expect(Math.abs(loop.width - (4 / 60) * b.width)).toBeLessThan(1);
    // The present bar's block is never narrower than 8 px, and the notes and the rests are two shades.
    expect((await page.locator('[data-part="map-now"]').boundingBox())?.width).toBeGreaterThanOrEqual(8);
    const fills = await page.locator(".play-map rect").evaluateAll((rects) => [rects[0], rects[30]].map((r) => (r === undefined ? "" : getComputedStyle(r).fill)));
    expect(new Set(fills).size).toBe(2);
  });

  test("the song map's keys are those of Position, and leave the speed alone", async ({ page }) => {
    await openSolo(page);
    await withSession(page, (s) => s.play.commands.seekBar(56));
    await expect(map(page)).toHaveAttribute("aria-valuetext", "bar 56 of 60");
    await map(page).focus();
    for (const [key, to] of [["ArrowLeft", 55], ["ArrowDown", 54], ["ArrowRight", 55], ["ArrowUp", 56], ["PageDown", 52], ["PageUp", 56], ["Home", 1], ["End", 60]] as const) {
      await page.keyboard.press(key);
      await expect(map(page), key).toHaveAttribute("aria-valuenow", String(to));
    }
    expect((await transport(page))?.speed).toBe(1);
  });

  test("the loop panel: 31 to 38 typed; a wrong pair says so; 4 bars from the present bar; its keys are its own; Escape and a press outside change nothing", async ({ page }) => {
    await openSolo(page);
    const loop = async (): Promise<number[] | null> => {
      const l = (await transport(page))?.loop;
      return l == null ? null : [l.fromBar, l.toBar];
    };
    const [from, to] = [page.getByRole("textbox", { name: "Loop bars from" }), page.getByRole("textbox", { name: "Loop bars to" })];
    const width = (await loopField(page).boundingBox())?.width;
    await loopField(page).click();
    await expect(from).toBeFocused();
    await expect(from).toHaveValue("31");
    await expect(to).toHaveValue("31");
    expect(await from.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 2]);
    await expect(from).toHaveAttribute("inputmode", "numeric");
    await from.fill("61");
    await page.keyboard.press("Enter");
    await expect(from).toHaveAccessibleDescription("Type a bar from 1 to 60");
    await expect(from).toHaveAttribute("aria-invalid", "true");
    await from.fill("38");
    await to.fill("31");
    await page.keyboard.press("Enter");
    await expect(to).toHaveAccessibleDescription("The last bar cannot come before the first");
    await expect(from).not.toHaveAttribute("aria-invalid", "true");
    await to.fill(" lf");
    await to.press("ArrowUp");
    expect(await transport(page)).toMatchObject({ playing: false, speed: 1, loop: null });
    await page.keyboard.press("Escape");
    await expect(from).toHaveCount(0);
    await expect(loopField(page)).toBeFocused();
    await loopField(page).click();
    await page.getByRole("heading", { level: 1 }).click();
    await expect(from).toHaveCount(0);
    expect(await loop()).toBeNull();

    await loopField(page).click();
    await from.fill("31");
    await to.fill("38");
    await page.keyboard.press("Enter");
    await expect(from).toHaveCount(0);
    await expect(loopField(page)).toBeFocused();
    await expect(loopField(page)).toHaveAccessibleName("Loop bars 31 to 38");
    expect((await loopField(page).boundingBox())?.width, "as wide on as off").toBe(width);

    // With a loop set the lengths count from its start; with none, from the present bar, also while it plays.
    await withSession(page, (s) => s.play.commands.seekBar(35));
    await loopField(page).click();
    await expect(page.getByRole("button", { name: "8 bars" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "2 bars" }).click();
    expect(await loop()).toEqual([31, 32]);
    await page.getByRole("button", { name: "Clear loop" }).click();
    await withSession(page, (s) => s.play.commands.seekBar(58));
    await loopField(page).click();
    await expect(page.getByText("From bar 58")).toBeVisible();
    await page.getByRole("button", { name: "4 bars" }).click();
    expect(await loop()).toEqual([58, 60]);
    await expect(loopField(page)).toBeFocused();
  });

  test("the ends on the song map: B dragged sets the loop once, Escape and the strip leave it, keys move an end, and clearing gives the focus to the loop field", async ({ page }) => {
    await openSolo(page);
    const [a, b] = [page.getByRole("slider", { name: "Loop start on the map" }), page.getByRole("slider", { name: "Loop end on the map" })];
    await expect(a).toHaveCount(0);
    const at = async (): Promise<{ x: number; y: number; width: number; height: number }> => (await map(page).boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    const before = await at();
    await withSession(page, (s) => s.play.commands.setLoopBars(31, 34));
    expect(await at(), "nothing moves when a loop is set").toEqual(before);
    const x = (bars: number): number => before.x + (bars / 60) * before.width;
    const size = async (end: typeof a): Promise<{ x: number; y: number; width: number; height: number }> => (await end.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
    for (const end of [a, b]) {
      const box = await size(end);
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(24);
      expect(box.y + box.height, "over the strip, not on it").toBeLessThanOrEqual(before.y + 0.5);
    }
    expect(Math.abs((await size(a)).x - x(30))).toBeLessThan(1);

    const said = await page.evaluate(() => {
      const region = document.querySelector(".play-status") as Element;
      const w = window as unknown as { __said: string[] };
      w.__said = [];
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if ((n.textContent ?? "").trim() !== "") w.__said.push((n.textContent ?? "").trim());
      }).observe(region, { subtree: true, childList: true, characterData: true });
      return w.__said.length;
    });
    const cut = await withSession(page, (s) => s.play.frame.get()?.cut ?? 0);
    const grab = await size(b);
    const [px, py] = [grab.x + grab.width / 2, grab.y + grab.height / 2];
    await page.mouse.move(px, py);
    await page.mouse.down();
    await page.mouse.move(px + (x(44) - x(34)), py, { steps: 10 });
    await expect(page.locator(".play-map-end-label")).toHaveText("Bar 44");
    await expect(b).toHaveAttribute("aria-valuetext", "end of bar 44");
    const line = (await page.locator('[data-part="map-loop"]').boundingBox()) ?? { x: 0, width: 0 };
    expect(Math.abs(line.x + line.width - x(44)), "the line follows").toBeLessThan(1);
    expect((await transport(page))?.loop, "not before it is let go").toMatchObject({ fromBar: 31, toBar: 34 });
    await page.mouse.up();
    await expect.poll(async () => (await transport(page))?.loop?.toBar).toBe(44);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => (window as unknown as { __said: string[] }).__said.slice()), "set once").toEqual(["Loop bars 31 to 44"]);
    expect(said).toBe(0);
    expect(await withSession(page, (s) => s.play.frame.get()?.cut ?? 0), "an end never seeks").toBe(cut);
    await expect(page.locator(".play-map-end-label")).toHaveCount(0);

    // Held and dragged past the other end, Escape: nothing changes. They cannot pass each other.
    const held = await size(a);
    await page.mouse.move(held.x + 4, held.y + 12);
    await page.mouse.down();
    await page.mouse.move(x(59), held.y + 12, { steps: 4 });
    await expect(a).toHaveAttribute("aria-valuenow", "44");
    await page.keyboard.press("Escape");
    await page.mouse.up();
    expect((await transport(page))?.loop).toMatchObject({ fromBar: 31, toBar: 44 });
    await expect(a).toHaveAttribute("aria-valuenow", "31");

    await b.focus();
    for (const [key, bar] of [["ArrowLeft", 43], ["ArrowUp", 44], ["PageDown", 40], ["PageUp", 44], ["End", 60], ["Home", 31]] as const) {
      await page.keyboard.press(key);
      await expect(b, key).toHaveAttribute("aria-valuetext", `end of bar ${String(bar)}`);
    }
    expect((await transport(page))?.speed).toBe(1);
    // A loop of one bar: the two stand side by side.
    expect((await size(b)).x - (await size(a)).x).toBeGreaterThanOrEqual(23.5);
    // The strip between them seeks as before.
    await withSession(page, (s) => s.play.commands.setLoopBars(31, 44));
    await page.mouse.click(x(36.5), before.y + 12);
    await expect.poll(() => bar(page)).toBe(37);
    await b.focus();
    await withSession(page, (s) => s.play.commands.clearLoop());
    await expect(loopField(page)).toBeFocused();
    await expect(a).toHaveCount(0);
    expect(await at()).toEqual(before);
  });

  test("where the row has no room the field is in More, with the focus, and comes back; on a phone there is no map and More has Go to bar", async ({ page }) => {
    await openSolo(page);
    await field(page).focus();
    await page.setViewportSize({ width: 800, height: 900 });
    await expect(field(page)).toHaveCount(0);
    await expect(moreButton(page)).toBeFocused();
    const sheet = await openMore(page);
    await expect(sheet.getByRole("textbox", { name: "Go to bar" })).toHaveValue("31");
    await page.keyboard.press("Escape");
    await page.setViewportSize({ width: 1180, height: 820 });
    await expect(field(page)).toBeVisible();

    await page.setViewportSize({ width: 844, height: 390 });
    await expect(map(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Previous bar" })).toHaveCount(0);
    await openMore(page);
    await box$(page).fill("56");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await bar(page)).toBe(56);
    await openMore(page);
    await page.getByRole("button", { name: "First note, bar 31" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await bar(page)).toBe(31);
  });
});

test("a bookmark is saved from the row with its loop, flags the song map, and the flag goes back to it", async ({ page }) => {
  await openFixture(page);
  await withSession(page, (s) => {
    s.play.commands.setLoopBars(5, 6);
    s.play.commands.seekBar(5);
  });
  const button = page.getByRole("button", { name: "Bookmark", exact: true });
  await button.click();
  const name = page.getByRole("textbox", { name: "Name" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Bar 5");
  // Typing is typing: the space does not start the piece.
  await page.keyboard.type("Solo pickup");
  await page.keyboard.press("Enter");
  await expect(button).toBeFocused();
  expect((await transport(page))?.playing).toBe(false);
  await withSession(page, (s) => {
    s.play.commands.clearLoop();
    s.play.commands.seekBar(1);
  });
  const flag = page.getByRole("button", { name: "Bookmark Solo pickup, bar 5" });
  await flag.click();
  await expect.poll(() => transport(page)).toMatchObject({ bar: 5, loop: { fromBar: 5, toBar: 6 } });
  await button.click();
  await page.getByRole("button", { name: "Remove Solo pickup" }).click();
  await expect(flag).toHaveCount(0);
});

test("the names of a file's sections stand over the song map, clear of the flags and the loop, and go to their bars", async ({ page }) => {
  const bar = "7.2.4 9.3.4 7.3.4 9.4.4";
  const text = `\\title "Named"\n\\tempo 120\n\\section "Intro" ${[bar, bar, bar, bar, `\\section "Solo 1" ${bar}`, bar, bar, bar].join(" |\n")}`;
  await openApp(page);
  const id = await withSession(
    page,
    async (s, file) => {
      await s.library.commands.importFile(new File([file], "named.atex"));
      const added = await s.library.commands.acceptImport("quiet");
      return added.ok ? (added.id ?? "") : "";
    },
    text,
  );
  await show(page, id);
  await withSession(page, (s) => {
    s.play.commands.setLoopBars(5, 6);
    s.play.commands.seekBar(5);
    s.play.commands.addBookmark("Lick", { bar: 5 });
  });
  const intro = page.getByRole("button", { name: "Section Intro, bar 1" });
  const solo = page.getByRole("button", { name: "Section Solo 1, bar 5" });
  const boxes = await Promise.all(
    [page.getByRole("button", { name: "Bookmark Lick, bar 5" }), page.getByRole("slider", { name: "Loop start on the map" }), solo].map((l) => l.boundingBox()),
  );
  const [flag, end, name] = boxes;
  expect(flag!.y + flag!.height).toBeLessThanOrEqual(end!.y + 0.5);
  expect(end!.y + end!.height).toBeLessThanOrEqual(name!.y + 0.5);
  await intro.click();
  await expect.poll(() => transport(page)).toMatchObject({ bar: 1, loop: null });
  await page.keyboard.press("ArrowRight");
  await expect(solo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => transport(page)).toMatchObject({ bar: 5 });
});
