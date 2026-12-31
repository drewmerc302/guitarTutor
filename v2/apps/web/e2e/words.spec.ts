import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";

/**
 * The words a person reads (UX-11a, UX-12a, ledger J68): what is on the screen,
 * the names a screen reader gives the controls, and the options of a list. Code
 * and the specs keep "lens" and "stage" as names of their own; a person reads
 * "Show", "saved view", "Shape on the neck" and "Stand view". Everything is in
 * American English.
 */
test.use({ deviceScaleFactor: 1, viewport: { width: 1180, height: 820 } });

const OLD_WORDS = /\b(lens|lenses|stage)\b|Keep this pattern|Open in player|^(Lower|Higher)$/i;
const BRITISH = /\b(practis(e|ed|es|ing)|colour\w*|centre\w*|centred|behaviour\w*|recognis\w*|organis\w*|favourit\w*|grey\w*|metre\w*|licence\w*|cancelled|cancelling|labelled|labelling|catalogue\w*|honour\w*|neighbour\w*)\b/i;

/** A date written day first ("20 Dec 2026") or with a month name ("December 21"). A month on its own, as a heatmap column head ("Dec"), is allowed (04 section 6.2). */
const MONTH = "(Jan(uary)?|Feb(ruary)?|Mar(ch)?|Apr(il)?|May|June?|July?|Aug(ust)?|Sep(t(ember)?)?|Oct(ober)?|Nov(ember)?|Dec(ember)?)";
const WORDY_DATE = new RegExp(`\\b\\d{1,2} ${MONTH}\\b|\\b${MONTH} \\d{1,2}\\b`);

/** Every piece of text a person can read or hear in the window: the text, the names and descriptions given for screen readers, and the options of the lists. */
async function readable(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = new Set<string>();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = (node.textContent ?? "").trim();
      const parent = node.parentElement;
      if (text === "" || parent === null || parent.closest("script, style, svg[data-neck]") !== null) continue;
      out.add(text);
    }
    for (const el of document.querySelectorAll("[aria-label], [title], [placeholder], [aria-roledescription], [alt]")) {
      for (const name of ["aria-label", "title", "placeholder", "aria-roledescription", "alt"]) {
        const value = el.getAttribute(name);
        if (value !== null && value.trim() !== "") out.add(value.trim());
      }
    }
    return [...out];
  });
}

async function expectWords(page: Page, where: string): Promise<void> {
  await page.waitForTimeout(150);
  const words = await readable(page);
  expect(
    words.filter((w) => OLD_WORDS.test(w)),
    `${where}: the words of UX-11a`,
  ).toEqual([]);
  expect(
    words.filter((w) => WORDY_DATE.test(w)),
    `${where}: dates are written 2026-12-20`,
  ).toEqual([]);
  expect(
    words.filter((w) => BRITISH.test(w)),
    `${where}: American spelling`,
  ).toEqual([]);
}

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

test("Play: the shape on the neck, staying on it, the stand view and its keys, and the neck options", async ({ page }) => {
  await openApp(page);
  const id = await addSong(page);
  expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
  await expect(page.locator(".play-lens-name .play-lens-caption")).toHaveText("Shape on the neck");
  await expect(page.getByRole("checkbox", { name: "Stay on this shape" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Stand view", exact: true })).toBeVisible();
  await expectWords(page, "Play");
  await page.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("button", { name: "Neck options" }).click();
  await expect(page.getByRole("group", { name: "Color by" })).toBeVisible();
  await expectWords(page, "the neck options");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Stand view", exact: true }).click();
  await expect(page.getByRole("button", { name: "Leave stand view" })).toBeFocused();
  await expectWords(page, "the stand view");
  await page.getByRole("button", { name: "Leave stand view" }).click();
  await page.keyboard.press("?");
  await expect(page.getByText("Stand view on or off.")).toBeVisible();
  await expectWords(page, "the list of keys");
});

test("Practice: Save, the frets, and the scales say major and natural minor", async ({ page }) => {
  await openApp(page, { hash: "#/practice/scales" });
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  // DX-06: at 1180 wide the neck is a page of 12 frets, and the pager in place of Lower and Higher frets names the frets of each.
  await expect(page.getByRole("group", { name: "Frets", exact: true }).getByRole("radio")).toHaveCount(2);
  for (const name of ["0 to 12", "12 to 24"]) await expect(page.getByRole("group", { name: "Frets", exact: true }).getByRole("radio", { name, exact: true })).toBeAttached();
  await expectWords(page, "Practice");
  // The scale list is one choice: a radio group of rows.
  await expect(page.getByRole("radiogroup", { name: "Scale" }).getByRole("radio")).toHaveText(["Major", "Natural minor", "Minor pentatonic", "Major pentatonic", "Blues"]);
  await page.getByText(/^All \d+ scales/).click();
  await expect(page.getByRole("radiogroup", { name: "Modes of the major scale" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(/\b(Ionian|Aeolian)\b(?! augmented)/);
  await expectWords(page, "the scale list");
});

test("Practice and what was saved: saved views, See it as a song, and every kind of drill", async ({ page }) => {
  await openApp(page, { hash: "#/practice/scales" });
  await expectWords(page, "Practice, a scale");
  for (const kind of ["strumming", "keys", "click"] as const) {
    await withSession(page, (s, k) => s.practice.commands.changeDrill(k), kind);
    await expectWords(page, `Practice, ${kind}`);
  }
  await withSession(page, (s) => s.practice.commands.changeDrill("strumming"));
  await page.getByRole("link", { name: "Progress" }).click();
  await expectWords(page, "Progress on a first visit");
  await withSession(page, (s) => void s.practice.commands.logSession(30, "Lesson"));
  await expectWords(page, "Progress");
  await page.getByRole("link", { name: "Practice", exact: true }).click();
  await expectWords(page, "Practice, with what was done last time");
  await page.goBack();
  await page.goBack();
  await page.locator('[data-part="more"]').click();
  await expect(page.getByRole("button", { name: "See it as a song" })).toBeVisible();
  await page.keyboard.press("Escape");
  await withSession(page, (s) => s.shell.commands.openScreen("library"));
  await expect(page.getByText("Song title", { exact: true })).toBeVisible();
  await expectWords(page, "the empty page of songs");
  await withSession(page, (s) => void s.explore.commands.saveLens("Morning box"));
  await page.goto("/#/saved");
  await page.getByRole("tab", { name: "Saved views" }).click();
  await expect(page.getByText("Saved view", { exact: true })).toBeVisible();
  await expectWords(page, "what was saved");
  await page.getByRole("link", { name: "Build a progression" }).click();
  await expect(page.getByText("Press a chord above to start")).toBeVisible();
  await expectWords(page, "your own progression");
  await page.getByRole("button", { name: "Settings" }).click();
  await expectWords(page, "Settings");
});
