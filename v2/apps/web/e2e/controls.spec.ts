import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";
import { audit, type Audit } from "./support/controls";

/**
 * The control kit on every screen (UX-01a, ledger J74): shape says what a
 * control is, ink fill means chosen, one yellow Go button per screen and only
 * Go is yellow, no spot ink on a control, a disabled control keeps a dashed
 * edge, every target is 44 px, and a choice of up to five is a row while more
 * is a list. Each screen is looked at in its states, at stand size and on a
 * phone.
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

async function go(page: Page, screen: "play" | "explore" | "practice" | "library"): Promise<void> {
  await withSession(page, (s, name) => s.shell.commands.openScreen(name), screen);
  await page.waitForTimeout(150);
}

/** Every rule, with the yellow control the screen should have: its kind is Go, and there is that one or none. */
async function expectKit(page: Page, where: string, goes: number): Promise<Audit> {
  await withSession(page, (s) => s.shell.commands.dismissToast());
  const found = await audit(page);
  expect(found.unkinded, `${where}: every control is one of the kinds`).toEqual([]);
  expect(found.inkNotChosen, `${where}: ink fill means chosen`).toEqual([]);
  expect(found.chosenWithoutCheck, `${where}: what is chosen has a check`).toEqual([]);
  expect(found.yellow.length, `${where}: one yellow control at most: ${found.yellow.join(", ")}`).toBe(goes);
  for (const y of found.yellow) expect(y, `${where}: only Go is yellow`).toMatch(/^go: /);
  expect(found.spotInk, `${where}: no spot ink on a control`).toEqual([]);
  expect(found.disabledNotDashed, `${where}: disabled keeps the dashed edge`).toEqual([]);
  expect(found.small, `${where}: targets of 44 px`).toEqual([]);
  expect(found.misdrawn, `${where}: each kind drawn as it is`).toEqual([]);
  expect(found.rowsAndLists, `${where}: up to five is a row, more is a list`).toEqual([]);
  return found;
}

for (const [width, height] of [
  [1180, 820],
  [844, 390],
] as const) {
  test.describe(`at ${String(width)} by ${String(height)}`, () => {
    test.use({ viewport: { width, height } });

    test("Library and Play, empty and with a song; Stage; the sheets of Play", async ({ page }) => {
      test.setTimeout(90_000);
      await openApp(page);
      await expectKit(page, "Library, empty", 0);
      await page.getByRole("button", { name: "Progression builder" }).click();
      await expectKit(page, "the progression builder", 0);
      await go(page, "play");
      await expectKit(page, "Play, nothing in the Library", 0);

      const id = await addSong(page);
      await go(page, "library");
      await expectKit(page, "Library, with a song", 0);
      await go(page, "play");
      await expectKit(page, "Play, a song to pick", 0);
      expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
      await withSession(page, (s) => s.play.commands.seekBar(6));
      await page.waitForTimeout(200);
      const play = await expectKit(page, "Play with a song", 1);
      expect(play.yellow[0]).toMatch(/"(Play|Pause)/);
      await withSession(page, (s) => s.play.commands.loopCurrentBar());
      await expectKit(page, "Play with a loop", 1);
      await withSession(page, (s) => s.play.commands.setClockMode("step"));
      const step = await expectKit(page, "Play, one note at a time", 1);
      expect(step.yellow[0]).toMatch(/Next note/);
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

    test("Explore: every kind of view, the chart, an overlay and the chord designer", async ({ page }) => {
      test.setTimeout(90_000);
      await openApp(page, { hash: "#/explore" });
      await page.waitForTimeout(200);
      const scale = await expectKit(page, "Explore, a scale", 1);
      expect(scale.yellow[0]).toMatch(/Hear it/);
      for (const choice of [
        { type: "chord", quality: "maj" },
        { type: "arpeggio", quality: "m7" },
        { type: "triads", quality: "maj" },
        { type: "intervals", degrees: ["1", "b3", "5"] },
      ] as const) {
        await withSession(page, (s, c) => s.explore.commands.setLens(c as never), choice);
        await page.waitForTimeout(150);
        await expectKit(page, `Explore, ${choice.type}`, 1);
      }
      await withSession(page, (s) => {
        s.explore.commands.setLens({ type: "chord", quality: "maj" });
        s.explore.commands.setDesigner(true);
      });
      await expectKit(page, "Explore, building a chord", 1);
      await withSession(page, (s) => {
        s.explore.commands.setDesigner(false);
        s.explore.commands.setChordView("chart");
      });
      await page.waitForTimeout(150);
      await expectKit(page, "Explore, the chord chart", 1);
      await withSession(page, (s) => {
        s.explore.commands.setLens({ type: "scale", scale: "minor-pentatonic" });
        s.explore.commands.setOverlay({ type: "chord", quality: "m7" });
      });
      await expectKit(page, "Explore, an overlay", 1);
      await page.getByRole("button", { name: "Settings" }).click();
      await expectKit(page, "Settings over Explore", 1);
    });

    test("Practice: each kind of drill, the picker, the speed trainer and the history", async ({ page }) => {
      test.setTimeout(90_000);
      await openApp(page, { hash: "#/practice" });
      await page.waitForTimeout(200);
      const start = await expectKit(page, "Practice, a scale", 1);
      expect(start.yellow[0]).toMatch(/Start/);
      await page.getByRole("button", { name: /^Change drill/ }).click();
      await expectKit(page, "Practice, the picker on a scale", 1);
      for (const kind of ["Strumming", "Through the keys", "Just a click"]) {
        await page.getByRole("dialog").getByRole("radio", { name: kind, exact: true }).check({ force: true });
        await expectKit(page, `Practice, the picker on ${kind}`, 1);
      }
      await page.keyboard.press("Escape");
      await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
      await expectKit(page, "Practice, strumming a chord", 1);
      await withSession(page, (s) => s.practice.commands.setStrumWhat("progression"));
      await expectKit(page, "Practice, strumming a progression", 1);
      await withSession(page, (s) => {
        s.practice.commands.changeDrill("keys");
        s.practice.commands.setTrainer({ step: 4, everyBars: 24, target: 140 } as never);
      });
      await expectKit(page, "Practice, through the keys", 1);
      // On a phone on its side the transport is one row, and the trainer is in More.
      if (width >= 1000) {
        await page.getByRole("button", { name: /^Speed up by itself:/ }).click();
        await expectKit(page, "Practice, the speed trainer", 1);
        await page.keyboard.press("Escape");
      }
      // The pointer is still over the field that was pressed, which draws it darker: it is not what is being looked at.
      await page.mouse.move(0, 0);
      await withSession(page, (s) => {
        s.practice.commands.changeDrill("click");
        s.practice.commands.setSilentBars({ play: 3, mute: 1 });
      });
      await expectKit(page, "Practice, the click", 1);
      await page.getByRole("button", { name: "History" }).click();
      await expectKit(page, "Practice, the history", 0);
    });
  });
}

test("the neck is drawn as it was: its pictures stay those of neck.spec.ts, and nothing in it is a control of the kit", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 });
  await openApp(page, { hash: "#/explore" });
  await page.waitForTimeout(200);
  expect(await page.locator("svg[data-neck] [data-control]").count()).toBe(0);
});
