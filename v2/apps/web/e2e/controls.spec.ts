import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";
import { audit, type Audit } from "./support/controls";
import { settled, textOutOfControls } from "./support/layout";

/**
 * The control kit on every screen (UX-01a, ledger J74; 04 section 3.2): shape
 * says what a control is, ink fill means chosen, one red Go button per screen
 * and no yellow control (DX-04), no spot ink on a control, a disabled control
 * keeps a dashed edge, every target is as large as the density asks (DX-02: 44
 * px on touch; 32 px controls and 28 px list rows with a mouse), and a choice
 * of up to five is a row while more is a list. Each screen is looked at in its
 * states, at stand size with a mouse and on touch, and on a phone.
 */
test.use({ deviceScaleFactor: 1 });

async function addSong(page: Page): Promise<string> {
  return withSession(
    page,
    async (s, file) => {
      const read = await s.library.commands.importFile(new File([file.text], `${file.name}.atex`));
      if (!read.ok) throw new Error(read.message);
      const added = await s.library.commands.acceptImport();
      if (!added.ok || added.id === undefined) throw new Error("not added");
      return added.id;
    },
    SONG,
  );
}

async function go(page: Page, screen: "play" | "practice" | "library"): Promise<void> {
  await withSession(page, (s, name) => s.shell.commands.openScreen(name), screen);
  await page.waitForTimeout(150);
}

/** Every rule, with the Go control the screen should have: red, and that one or none. */
async function expectKit(page: Page, where: string, goes: number): Promise<Audit> {
  await withSession(page, (s) => s.shell.commands.dismissToast());
  const found = await audit(page);
  expect(found.unkinded, `${where}: every control is one of the kinds`).toEqual([]);
  expect(found.inkNotChosen, `${where}: ink fill means chosen`).toEqual([]);
  expect(found.chosenWithoutCheck, `${where}: what is chosen has a check`).toEqual([]);
  expect(found.goes.length, `${where}: one red Go at most: ${found.goes.join(", ")}`).toBe(goes);
  expect(found.yellow, `${where}: no control is yellow, Go included (DX-04)`).toEqual([]);
  expect(found.spotInk, `${where}: no spot ink on a control`).toEqual([]);
  expect(found.disabledNotDashed, `${where}: disabled keeps the dashed edge`).toEqual([]);
  expect(found.small, `${where}: targets as large as the ${found.density} density asks (DX-02)`).toEqual([]);
  // Soft: a control too tall is a screen's to mend, and the rules after it are still looked at.
  expect.soft(found.large, `${where}: and no larger: controls as tall as the ${found.density} density's (DX-02)`).toEqual([]);
  expect.soft(found.uneven, `${where}: a choice is exactly the ${found.density} density's height`).toEqual([]);
  expect(found.misdrawn, `${where}: each kind drawn as it is`).toEqual([]);
  expect(found.rowsAndLists, `${where}: up to five is a row, more is a list`).toEqual([]);
  return found;
}

/** Opens the app at the density asked for: the root's `data-density` wins over the pointer (DX-02). */
async function openIn(page: Page, density: "mouse" | "touch", hash?: string): Promise<void> {
  await openApp(page, hash === undefined ? {} : { hash });
  await page.evaluate((d) => document.documentElement.setAttribute("data-density", d), density);
  await page.waitForTimeout(100);
}

for (const [width, height, density] of [
  [1180, 820, "mouse"],
  [1180, 820, "touch"],
  [844, 390, "mouse"],
] as const) {
  test.describe(`at ${String(width)} by ${String(height)}, ${density}`, () => {
    test.use({ viewport: { width, height } });

    test("Library and Play, empty and with a song; Stage; the sheets of Play", async ({ page }) => {
      test.setTimeout(90_000);
      await openIn(page, density);
      await expectKit(page, "Library, empty", 0);
      await page.goto("/#/practice/progressions/own");
      // The thin column of a tablet has the chords in a list.
      if (density === "touch") await page.getByLabel("Add a chord").selectOption("G");
      else await page.getByRole("button", { name: "Add G, I" }).click();
      await expectKit(page, "your own progression", 1);

      const id = await addSong(page);
      await go(page, "library");
      await expectKit(page, "Library, with a song", 0);
      expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
      await withSession(page, (s) => s.play.commands.seekBar(6));
      await page.waitForTimeout(200);
      const play = await expectKit(page, "Play with a song", 1);
      expect(play.goes[0]).toMatch(/"(Play|Pause)/);
      await withSession(page, (s) => s.play.commands.loopCurrentBar());
      await expectKit(page, "Play with a loop", 1);
      await withSession(page, (s) => s.play.commands.setClockMode("step"));
      const step = await expectKit(page, "Play, one note at a time", 1);
      expect(step.goes[0]).toMatch(/Next note/);
      await withSession(page, (s) => s.play.commands.setClockMode("metric"));
      await page.getByRole("button", { name: /^More/ }).click();
      await page.getByRole("button", { name: "Neck options" }).click();
      await expectKit(page, "Play, the neck options", 1);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await withSession(page, (s) => s.play.commands.openTrackPicker());
      await page.waitForTimeout(150);
      await expectKit(page, "Play, the tracks", 1);
      await withSession(page, (s) => s.play.commands.closeTrackPicker());
      await withSession(page, (s) => s.play.commands.toggleStage());
      await page.waitForTimeout(200);
      await expectKit(page, "Stand view", 1);
      await withSession(page, (s) => s.play.commands.toggleStage());
    });

    test("The neck: every kind of view, the chart and the chord designer", async ({ page }) => {
      test.setTimeout(90_000);
      await openIn(page, density, "#/practice/scales");
      await page.waitForTimeout(200);
      const scale = await expectKit(page, "The neck, a scale", 1);
      expect(scale.goes[0]).toMatch(/Start/);
      for (const choice of [
        { type: "chord", quality: "maj" },
        { type: "arpeggio", quality: "m7" },
        { type: "triads", quality: "maj" },
        { type: "intervals", degrees: ["1", "b3", "5"] },
      ] as const) {
        await withSession(page, (s, c) => s.explore.commands.setLens(c as never), choice);
        await page.waitForTimeout(150);
        // Intervals have no drill: Hear it stands where Start does.
        await expectKit(page, `The neck, ${choice.type}`, 1);
      }
      await withSession(page, (s) => {
        s.explore.commands.setLens({ type: "chord", quality: "maj" });
        s.explore.commands.setDesigner(true);
      });
      await expectKit(page, "The neck, building a chord", 1);
      await withSession(page, (s) => {
        s.explore.commands.setDesigner(false);
        s.explore.commands.setChordView("chart");
      });
      await page.waitForTimeout(150);
      await expectKit(page, "The neck, the chord chart", 1);
      await withSession(page, (s) => s.explore.commands.setLens({ type: "scale", scale: "minor-pentatonic" }));
      await page.getByRole("button", { name: "Settings" }).click();
      await expectKit(page, "Settings over Practice", 1);
    });

    test("Practice: each kind of drill, More and Progress", async ({ page }) => {
      test.setTimeout(90_000);
      await openIn(page, density, "#/practice/scales");
      await page.waitForTimeout(200);
      const start = await expectKit(page, "Practice, a scale", 1);
      expect(start.goes[0]).toMatch(/Start/);
      await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
      await expectKit(page, "Practice, strumming a progression", 1);
      await withSession(page, (s) => {
        s.practice.commands.changeDrill("keys");
        s.practice.commands.setTrainer({ step: 4, everyBars: 24, target: 140 } as never);
      });
      await expectKit(page, "Practice, through the keys", 1);
      // At these widths the transport is one row, and the trainer is in More.
      await page.locator("[data-part=more]").click();
      await settled(page);
      await expectKit(page, "Practice, More with the speed trainer", 1);
      await page.keyboard.press("Escape");
      // The pointer is still over the field that was pressed, which draws it darker: it is not what is being looked at.
      await page.mouse.move(0, 0);
      await withSession(page, (s) => {
        s.practice.commands.changeDrill("click");
        s.practice.commands.setSilentBars({ play: 3, mute: 1 });
      });
      await expectKit(page, "Practice, the click", 1);
      await page.locator("[data-part=more]").click();
      await page.getByRole("link", { name: "Progress" }).click();
      await withSession(page, (s) => {
        s.practice.commands.logSession(30, "Lesson");
        s.practice.commands.setNextSessionNote("Start at 60.");
        s.shell.commands.dismissToast();
      });
      await page.getByRole("button", { name: "Change the sessions of this day" }).click();
      await expectKit(page, "Progress", 0);
      await page.evaluate(() => void (window.location.hash = "#/practice"));
      await page.locator(".hub-card").first().waitFor();
      await expectKit(page, "Practice, the page all of it starts from", 1);
      await page.evaluate(() => void (window.location.hash = "#/practice/first-chords"));
      await page.locator(".basics-chord").first().waitFor();
      await expectKit(page, "First chords", 1);
      await page.getByRole("button", { name: "Tuner" }).click();
      await settled(page);
      await expectKit(page, "The tuner", 1);
    });
  });
}

// a11y-dense-d1 finding 6: at 200% text the names on the rail's rows of choices, on toggles and on field buttons wrap or the control grows; none runs out of its face.
for (const [width, height, density] of [
  [1180, 820, "mouse"],
  [1180, 820, "touch"],
  [844, 390, "mouse"],
  [768, 1024, "touch"],
] as const) {
  test(`200% text at ${String(width)} by ${String(height)}, ${density}: no name runs out of its control on any screen`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await openIn(page, density, "#/practice/scales");
    await page.addStyleTag({ content: "html { font-size: 200%; }" });
    await page.waitForTimeout(200);
    const expectNoSpill = async (where: string): Promise<void> => {
      await withSession(page, (s) => s.shell.commands.dismissToast());
      await page.waitForTimeout(150);
      expect(await textOutOfControls(page), `${where}: no name runs out of its control`).toEqual([]);
    };
    await expectNoSpill("The neck, a scale");
    for (const choice of [
      { type: "chord", quality: "maj" },
      { type: "intervals", degrees: ["1", "b3", "5"] },
    ] as const) {
      await withSession(page, (s, c) => s.explore.commands.setLens(c as never), choice);
      await expectNoSpill(`The neck, ${choice.type}`);
    }
    await page.getByRole("button", { name: "Settings" }).click();
    await expectNoSpill("Settings");
    await page.keyboard.press("Escape");
    await go(page, "practice");
    await expectNoSpill("Practice, a scale");
    await withSession(page, (s) => s.practice.commands.changeDrill("click"));
    await expectNoSpill("Practice, the click");
    await page.evaluate(() => void (window.location.hash = "#/practice"));
    await page.locator(".hub-card").first().waitFor();
    await expectNoSpill("Practice, the page all of it starts from");
    const id = await addSong(page);
    await go(page, "library");
    await expectNoSpill("Library, with a song");
    await go(page, "play");
    expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
    await expectNoSpill("Play with a song");
  });
}

test("the neck is drawn as it was: its pictures stay those of neck.spec.ts, and nothing in it is a control of the kit", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page, { hash: "#/practice/scales" });
  await page.waitForTimeout(200);
  expect(await page.locator("svg[data-neck] [data-control]").count()).toBe(0);
});
