import { expect, test, type Page } from "@playwright/test";
import { LEAD_AND_BASS, MIXED_TRACKS, ONE_AND_EMPTY } from "../test/play/support/tracks";
import { openApp, withSession } from "./support/app";

/**
 * Which track a file opens on, and changing it (UX-13a, UX-13b), in a real browser on the real session: the files go through the import worker
 * and play on the audio clock.
 */
test.use({ viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 });

type Piece = { name: string; text: string };

const upload = (piece: Piece): { name: string; mimeType: string; buffer: Buffer } => ({ name: `${piece.name}.atex`, mimeType: "application/octet-stream", buffer: Buffer.from(piece.text) });
const panel = (page: Page) => page.getByRole("region", { name: "Adding a file" });
const transport = (page: Page) => withSession(page, (s) => s.play.getState().transport);

/** Adds a file through the session as one of several (quiet), as a run of files would. */
async function addQuietly(page: Page, piece: Piece): Promise<string> {
  return withSession(
    page,
    async (session, file) => {
      const { commands } = session.library;
      const read = await commands.importFile(new File([file.text], `${file.name}.atex`));
      if (!read.ok) throw new Error(read.message);
      const added = await commands.acceptImport("quiet");
      if (!added.ok || added.id === undefined) throw new Error("no id");
      return added.id;
    },
    piece,
  );
}

async function show(page: Page, id: string): Promise<void> {
  expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page.locator(".play")).toBeVisible();
}

test("a song with other tracks has the balance of my part and the band in the bar, kept over a reload; a song without has none", async ({ page }) => {
  await openApp(page);
  const alone = await addQuietly(page, ONE_AND_EMPTY);
  const song = await addQuietly(page, MIXED_TRACKS);
  const balance = page.getByRole("slider", { name: "My part or the band" });
  const volume = page.getByRole("slider", { name: "Volume" });
  await show(page, alone);
  await expect(balance).toHaveCount(0);
  const before = await volume.boundingBox();
  await show(page, song);
  await expect(balance).toHaveAttribute("aria-valuetext", "Even");
  // It comes and moves nothing.
  expect(await volume.boundingBox()).toEqual(before);
  await balance.fill("100");
  await expect(balance).toHaveAttribute("aria-valuetext", "Only the band");
  await page.reload();
  await expect(balance).toHaveValue("100");
  // It is of the song on the screen: the Library has none.
  await page.getByRole("link", { name: "Songs" }).click();
  await expect(balance).toHaveCount(0);
});

test.describe("the track a file opens on (UX-13a)", () => {
  test("one multi-track file on its own stops at the confirm panel, with the default chosen and each track's notes listed, the empty one last", async ({ page }) => {
    await openApp(page);
    await page.locator('input[type="file"]').setInputFiles([upload(MIXED_TRACKS)]);
    await expect(panel(page)).toBeVisible();
    // The importer's own default is the empty click track; the session's pick is the guitar.
    await expect(panel(page).getByRole("radio", { name: /^Guitar, 6 strings/ })).toBeChecked();
    const radios = panel(page).getByRole("radio");
    await expect(radios).toHaveCount(4);
    await expect(panel(page).getByRole("radio", { name: /^Lead Vocal, 6 strings.*32 notes$/ })).toBeVisible();
    const none = panel(page).locator("[data-no-notes]");
    await expect(none).toHaveCount(1);
    await expect(none).toContainText("Click, 6 strings, No notes");
    // It is listed after the tracks that can be chosen.
    const last = await page.evaluate(() => {
      const list = document.querySelector("[data-no-notes]");
      const radio = [...document.querySelectorAll('.lib-import input[type="radio"]')].at(-1);
      return list !== null && radio !== undefined ? Boolean(radio.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) : false;
    });
    expect(last).toBe(true);
    await panel(page).getByRole("button", { name: "Add and play" }).click();
    await expect(page).toHaveURL(/#\/play$/);
    await expect(page.getByRole("button", { name: "Track: Guitar" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a file with one track to play does not stop at the panel when it has nothing to warn about", async ({ page }) => {
    await openApp(page);
    await page.locator('input[type="file"]').setInputFiles([upload(ONE_AND_EMPTY)]);
    await expect(page).toHaveURL(/#\/play$/);
    await expect(panel(page)).toHaveCount(0);
  });

  test("files added together take the default, and the list opens the first time each is played, never again", async ({ page }) => {
    await openApp(page);
    await page.locator('input[type="file"]').setInputFiles([upload(MIXED_TRACKS), upload(LEAD_AND_BASS)]);
    await expect(page).toHaveURL(/#\/library$/);
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => withSession(page, (s) => s.library.getState().total)).toBe(2);
    const id = await withSession(page, (s) => s.library.getState().rows.find((r) => r.title === "Mixed tracks")?.id ?? "");
    await show(page, id);
    const sheet = page.getByRole("dialog", { name: "Track" });
    await expect(sheet).toBeVisible();
    await expect(page.getByRole("button", { name: "Track: Guitar" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await show(page, id);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("the list shows each track's name, strings and notes, the one without notes last, and it cannot be chosen", async ({ page }) => {
    await openApp(page);
    await show(page, await addQuietly(page, MIXED_TRACKS));
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Track:/ }).click();
    const sheet = page.getByRole("dialog", { name: "Track" });
    const items = sheet.getByRole("group", { name: "Play this track" }).locator("button");
    await expect(items).toHaveCount(5);
    await expect(items.nth(0)).toHaveText(/Lead Vocal, 6 strings, 32 notes/);
    await expect(items.nth(1)).toHaveText(/Bass, 4 strings, 32 notes/);
    await expect(items.nth(4)).toHaveText(/Click, 6 strings, No notes/);
    await expect(items.nth(4)).toHaveAttribute("aria-disabled", "true");
    // The sheet slides in, and a forced press does not wait for it.
    await expect(items.nth(4)).toBeInViewport({ ratio: 1 });
    await items.nth(4).click({ force: true });
    await expect(sheet).toBeVisible();
    expect(await withSession(page, (s) => s.play.getState().tracks.find((t) => t.selected)?.name)).toBe("Guitar");
  });

  test("the track button shows the name of the track", async ({ page }) => {
    await openApp(page);
    await show(page, await addQuietly(page, LEAD_AND_BASS));
    await page.keyboard.press("Escape");
    const button = page.getByRole("button", { name: "Track: Lead guitar" });
    await expect(button).toBeVisible();
    await expect(button).not.toContainText("strings");
    await expect(button).not.toContainText("notes");
  });
});

test.describe("changing the track while a piece plays (UX-13b)", () => {
  async function playing(page: Page): Promise<void> {
    await openApp(page);
    await show(page, await addQuietly(page, LEAD_AND_BASS));
    await page.keyboard.press("Escape");
    await withSession(page, (s) => {
      s.play.commands.seekBar(5);
      s.play.commands.play();
    });
    await expect.poll(async () => (await transport(page))?.playing).toBe(true);
  }

  test("the track button opens the list while a piece plays, and it keeps playing under it", async ({ page }) => {
    await playing(page);
    const button = page.getByRole("button", { name: /^Track:/ });
    await expect(button).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.getByText("Pause to change this")).toHaveCount(0);
    await button.click();
    const sheet = page.getByRole("dialog", { name: "Track" });
    await expect(sheet).toBeVisible();
    const before = (await transport(page))?.bar ?? 0;
    await page.waitForTimeout(1500);
    const after = await transport(page);
    expect(after?.playing).toBe(true);
    expect(after?.bar ?? 0).toBeGreaterThanOrEqual(before);
  });

  test("choosing a track mid-play keeps playing near the same bar, with the same speed and loop", async ({ page }) => {
    await playing(page);
    await withSession(page, (s) => {
      s.play.commands.setSpeed(0.75);
      s.play.commands.setLoopBars(4, 6);
    });
    await page.getByRole("button", { name: /^Track:/ }).click();
    await page.getByRole("dialog", { name: "Track" }).getByRole("button", { name: /^Bass, 4 strings/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Track: Bass" })).toBeVisible();
    const after = await transport(page);
    expect(after).toMatchObject({ playing: true, speed: 0.75, loop: { fromBar: 4, toBar: 6 } });
    expect(after?.bar).toBeGreaterThanOrEqual(4);
    expect(after?.bar).toBeLessThanOrEqual(6);
    await page.waitForTimeout(800);
    expect((await transport(page))?.playing).toBe(true);
  });

  test("a paused piece stays paused at the same bar", async ({ page }) => {
    await playing(page);
    await withSession(page, (s) => s.play.commands.pause());
    const bar = (await transport(page))?.bar;
    await page.getByRole("button", { name: /^Track:/ }).click();
    await page.getByRole("dialog", { name: "Track" }).getByRole("button", { name: /^Bass, 4 strings/ }).click();
    await expect(page.getByRole("button", { name: "Track: Bass" })).toBeVisible();
    expect(await transport(page)).toMatchObject({ playing: false, bar });
  });

  /** Records every text the status region takes, from now on. */
  async function record(page: Page): Promise<void> {
    await page.evaluate(() => {
      const w = window as unknown as { said: string[] };
      w.said = [];
      const region = document.querySelector(".play-status");
      if (region === null) throw new Error("no status region");
      new MutationObserver((records) => {
        for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLElement && n.tagName === "P") w.said.push(n.textContent ?? "");
      }).observe(region, { childList: true, subtree: true });
    });
  }
  const said = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { said: string[] }).said);

  test("a track chosen mid-play is announced, and the reload does not say Paused", async ({ page }) => {
    await playing(page);
    await record(page);
    await page.getByRole("button", { name: /^Track:/ }).click();
    await page.getByRole("dialog", { name: "Track" }).getByRole("button", { name: /^Bass, 4 strings/ }).click();
    await expect(page.getByRole("button", { name: "Track: Bass" })).toBeVisible();
    await expect(page.locator(".play-status")).toContainText("Track: Bass");
    await page.waitForTimeout(500);
    const heard = await said(page);
    expect(heard).toContain("Track: Bass");
    expect(heard.filter((t) => /Paused|Playing/.test(t))).toEqual([]);
  });

  test("choosing the track that is already playing says its name again", async ({ page }) => {
    await playing(page);
    await record(page);
    for (let i = 0; i < 2; i++) {
      await page.getByRole("button", { name: /^Track:/ }).click();
      await page.getByRole("dialog", { name: "Track" }).getByRole("button", { name: /^Lead guitar, 6 strings/ }).click();
      await expect(page.locator(".play-status")).toContainText("Track: Lead guitar");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.waitForTimeout(1700);
    }
    expect((await said(page)).filter((t) => t === "Track: Lead guitar")).toHaveLength(2);
  });
});

test.describe("the list at its first play and in the confirm panel (a11y notes)", () => {
  test("closing the list that opened by itself puts the focus on the Track button", async ({ page }) => {
    await openApp(page);
    await show(page, await addQuietly(page, MIXED_TRACKS));
    const sheet = page.getByRole("dialog", { name: "Track" });
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("button", { name: "Track: Guitar" })).toBeFocused();
  });

  test("the tracks with no notes are a labeled list that the group of tracks is described by", async ({ page }) => {
    await openApp(page);
    await page.locator('input[type="file"]').setInputFiles([upload(MIXED_TRACKS)]);
    const list = panel(page).getByRole("list", { name: "Tracks with no notes (cannot be chosen)" });
    await expect(list.getByRole("listitem")).toHaveText(["Click, 6 strings, No notes"]);
    await expect(panel(page).getByRole("group", { name: "Track to play" })).toHaveAccessibleDescription("Tracks with no notes (cannot be chosen)");
  });

  test("with one track to play, the line naming it is described by the list too", async ({ page }) => {
    await openApp(page);
    const bent = ONE_AND_EMPTY.text.replace("7.2.4", "0.3{be bend (0 0 30 4 60 4)}.2");
    await page.locator('input[type="file"]').setInputFiles([upload({ name: "bent", text: bent })]);
    await expect(panel(page).getByRole("list", { name: "Tracks with no notes (cannot be chosen)" })).toBeVisible();
    await expect(panel(page).locator(".lib-track-only")).toHaveAccessibleDescription("Tracks with no notes (cannot be chosen)");
  });
});
