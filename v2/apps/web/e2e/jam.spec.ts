import { expect, test, type Page } from "@playwright/test";
import { openApp, withSession } from "./support/app";
import { audit } from "./support/controls";
import { clippedText, settled, sideways, smallTargets, textOutOfControls } from "./support/layout";

/** The page with a band to play over: what it plays, what the neck shows, and that the two go together. */

async function open(page: Page, width = 1440, height = 860): Promise<void> {
  await page.setViewportSize({ width, height });
  await openApp(page, { hash: "#/practice/jam" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Jam");
}
const go = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const now = (page: Page) => page.locator('.jam-chord[data-at="now"] strong');
/** How much of the lines round the landings is closed, of 100; -1 with lines that differ or none. */
const closed = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const dashes = new Set([...document.querySelectorAll('[data-part="landing-line"]')].map((l) => l.getAttribute("stroke-dasharray")));
    return dashes.size === 1 ? parseFloat([...dashes][0] ?? "-1") : -1;
  });

test("a band starts at a press, the chord of now moves on with it, and the line round the next note closes", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page);
  await withSession(page, (s) => s.jam.commands.setTempo(200));
  await expect(now(page)).toHaveText("Am");
  expect(await closed(page)).toBe(0);
  await go(page, "Start the band").click();
  await expect(go(page, "Pause the band")).toBeVisible({ timeout: 20_000 });
  // The key and the chords fold away: the neck has the room.
  await expect(page.getByRole("radiogroup", { name: "Key" })).toHaveCount(0);
  await page.waitForFunction(() => parseFloat(document.querySelector('[data-part="landing-line"]')?.getAttribute("stroke-dasharray") ?? "0") > 60);
  await expect(now(page)).toHaveText("F");
  await expect(page.locator('[data-part="neck-words"]')).toContainText("F: F, A, C. Land on C at");
  await page.keyboard.press("Space");
  await expect(go(page, "Start the band")).toBeVisible();
  const stood = await now(page).textContent();
  await page.waitForTimeout(1500);
  await expect(now(page)).toHaveText(stood ?? "");
  expect(errors).toEqual([]);
});

test("the key, the chords and what the neck shows are chosen by hand, and are there at the next visit", async ({ page }) => {
  await open(page);
  await page.getByRole("radiogroup", { name: "Minor or major" }).getByRole("radio", { name: "Major" }).click();
  await page.getByRole("radiogroup", { name: "Key" }).getByRole("radio", { name: "Eb" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Ballad in Eb major, 73 bpm");
  await expect(page.locator(".jam-chord strong")).toHaveText(["Eb", "Bb", "Cm", "Ab"]);
  await page.getByRole("button", { name: "Drums" }).click();
  await page.getByRole("radiogroup", { name: "Show" }).getByRole("radio", { name: "Triads" }).click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText("Eb: Eb G Bb, strings 1 to 3");
  await page.locator(".jam-chord").nth(2).click();
  await expect(page.getByRole("heading", { level: 3 })).toHaveText("Cm: C Eb G, strings 1 to 3");
  await withSession(page, (s) => s.flush());
  await page.reload();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Ballad in Eb major, 73 bpm");
  await expect(page.getByRole("button", { name: "Drums" })).toHaveAttribute("aria-pressed", "false");
});

test("a blues shuffle is a press away, plays, and lands on the next chord after bars of the same one", async ({ page }) => {
  await open(page);
  await page.getByRole("radiogroup", { name: "Minor or major" }).getByRole("radio", { name: "Major" }).click();
  await page.getByRole("radiogroup", { name: "Style" }).getByRole("radio", { name: "Blues shuffle" }).click();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText("Blues shuffle in A major, 92 bpm");
  await expect(page.locator(".jam-chord strong")).toHaveText("A7 A7 A7 A7 D7 D7 A7 A7 E7 D7 A7 E7".split(" "));
  await withSession(page, (s) => s.jam.commands.setTempo(200));
  await go(page, "Start the band").click();
  await expect(go(page, "Pause the band")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-part="landing-line"]')).toHaveCount(0);
  await expect(page.locator('[data-part="neck-words"]')).toContainText("Land on D7 at", { timeout: 10_000 });
  await expect(now(page)).toHaveText("D7");
});

test("solos are traded: a ring shows each note of the guitar on the neck, and then it is the player's turn", async ({ page }) => {
  await open(page);
  await page.getByRole("radiogroup", { name: "Song or solos" }).getByRole("radio", { name: "Trade solos" }).click();
  await withSession(page, (s) => s.jam.commands.setTempo(200));
  const turn = page.locator('[data-part="turn"]');
  const rings = page.locator('[data-part="solo-ring"][visibility="visible"]');
  await expect(turn).toContainText("Listen");
  await expect(rings).toHaveCount(0);
  await go(page, "Start the band").click();
  await expect(rings).toHaveCount(1, { timeout: 20_000 });
  const places = new Set<string>();
  for (let i = 0; i < 25; i++) {
    for (const at of await rings.evaluateAll((all) => all.map((ring) => ring.getAttribute("transform") ?? ""))) places.add(at);
    await page.waitForTimeout(80);
  }
  expect(places.size).toBeGreaterThan(2);
  await expect(turn).toContainText("Your turn");
  await expect(turn).toHaveAttribute("data-who", "you");
  await expect(page.locator('[data-part="solo-ring"]')).toHaveCount(0);
  await go(page, "Pause the band").click();
  await expect(page.getByRole("button", { name: "You, round 2 of 8" })).toHaveAttribute("aria-current", "true");
});

test("a bridge brings its own chords and scale, said before it comes, and the neck does not move", async ({ page }) => {
  await open(page);
  await go(page, "Done with the style, the key and the chords").click();
  await page.getByRole("button", { name: "Chorus, round 6 of 10" }).click();
  const top = async (): Promise<number> => (await page.locator(".jam-neck").boundingBox())?.y ?? -1;
  const before = await top();
  await page.locator(".jam-chord").nth(3).click();
  await expect(page.locator('[data-part="soon"]')).toHaveText("Next: D minor pentatonic");
  await expect(page.locator(".jam-count")).toHaveText("Bb in 4");
  expect(await top()).toBe(before);
  await page.getByRole("button", { name: "Bridge, round 7 of 10" }).click();
  await expect(page.locator(".jam-chord strong")).toHaveText(["Bb", "F", "Dm", "C"]);
  await expect(page.getByRole("heading", { level: 3 })).toHaveText("D minor pentatonic, box 4, frets 5 to 8");
  expect(await top()).toBe(before);
});

test("leaving the page stops the band", async ({ page }) => {
  await open(page);
  await go(page, "Start the band").click();
  await expect(go(page, "Pause the band")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Practice" }).click();
  await expect(page.locator(".hub-card")).toHaveCount(11);
  expect(await withSession(page, (s) => s.jam.getState().playing)).toBe("no");
});

test("with less motion the line closes beat by beat", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await go(page, "Start the band").click();
  await expect(go(page, "Pause the band")).toBeVisible({ timeout: 20_000 });
  const seen = new Set<number>();
  for (let i = 0; i < 25; i++) {
    seen.add(await closed(page));
    await page.waitForTimeout(100);
  }
  for (const part of seen) expect(part % 25, String(part)).toBe(0);
  expect(seen.size).toBeGreaterThan(1);
});

for (const [name, width, height, touch] of [
  ["a desk", 1440, 860, false],
  ["a tablet on its side", 1180, 820, true],
  ["a small laptop", 1280, 720, false],
] as const) {
  for (const style of ["ballad", "rock", "shuffle", "funk"] as const) test(`all of a ${style} is in the window on ${name}, by the rules of the controls`, async ({ page }) => {
    await page.addInitScript((d) => document.addEventListener("DOMContentLoaded", () => document.documentElement.setAttribute("data-density", d)), touch ? "touch" : "mouse");
    await open(page, width, height);
    // The longest names a style has.
    if (style !== "ballad") await withSession(page, (s, chosen) => (s.jam.commands.setStyle(chosen), s.jam.commands.setKey({ letter: "G", accidental: 1 }, true)), style);
    await settled(page);
    for (const [opened, solos] of [[true, false], [false, false], [false, true]] as const) {
      if (!opened && !solos) await go(page, "Done with the style, the key and the chords").click();
      // Solos add a line over the chords; the bridge of a blues has eight bars, and the others a longer name for the scale.
      if (solos) await withSession(page, (s, chosen) => (s.jam.commands.setSolos(true), s.jam.commands.toRound(chosen === "shuffle" ? 2 : 3), s.jam.commands.toChord(3)), style);
      await settled(page);
      // With the key and the chords folded, as it is while the band plays, nothing is under the window.
      if (!opened || height > 800) expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
      expect(await sideways(page)).toBe(0);
      expect(await clippedText(page, ".jam")).toEqual([]);
      expect(await textOutOfControls(page)).toEqual([]);
      if (touch) expect(await smallTargets(page, '[data-view="jam"]')).toEqual([]);
      const { density, goes, ...faults } = await audit(page, '[data-view="jam"]');
      expect(density).toBe(touch ? "touch" : "mouse");
      expect(goes).toHaveLength(1);
      for (const [rule, found] of Object.entries(faults)) expect(found, rule).toEqual([]);
    }
  });
}
