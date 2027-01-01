import { expect, test } from "@playwright/test";
import { openApp, withSession } from "./support/app";

/** The page all practice starts from, and the page of each thing that can be practiced. */
const PAGES = [
  ["Chords", "chords"],
  ["Scales", "scales"],
  ["Triads", "triads"],
  ["Arpeggios", "arpeggios"],
  ["Intervals", "intervals"],
  ["Technique", "technique"],
  ["Progressions", "progressions"],
  ["Jam", "jam"],
  ["Licks", "licks"],
  ["Metronome & Tuner", "metronome"],
  ["All 12 keys", "keys"],
] as const;

test("Practice opens on a card for each thing to practice, and each goes to a page of its own and back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openApp(page);
  const nav = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Practice" });
  await nav.click();
  await expect(page).toHaveURL(/#\/practice$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("What do you want to practice?");
  await expect(page.locator(".hub-card-name")).toHaveText(PAGES.map(([name]) => name));
  await expect(page.getByRole("link", { name: "Triads", exact: true })).toHaveAccessibleDescription(/^Three-note chords/);
  // Nothing was practiced yet, and all of it is in the window.
  await expect(page.getByRole("group", { name: "Pick up again" })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
  await expect(page.locator(".shell")).toHaveScreenshot("hub.png", { animations: "disabled", maxDiffPixels: 100 });
  for (const [name, slug] of PAGES) {
    await page.locator(".hub-card").and(page.getByRole("link", { name, exact: true })).click();
    await expect(page).toHaveURL(new RegExp(`#/practice/${slug}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(name);
    await (slug === "scales" ? page.getByRole("link", { name: "All practice" }) : nav).click();
    await expect(page.locator(".hub-card")).toHaveCount(PAGES.length);
  }
});

test("the songs are over the drills, and Show me opens the demo with a tour of five steps, each at its control", async ({ page }) => {
  await openApp(page, { hash: "#/practice", demo: true });
  const band = page.locator('[data-part="song-band"]');
  await expect(band.getByRole("link", { name: "Add a song" })).toHaveAttribute("href", "#/library");
  await band.getByRole("button", { name: "Show me, with a demo song" }).click();
  await expect(page).toHaveURL(/#\/play$/);
  const tour = page.locator('[data-part="tour"]');
  for (const [step, name] of ["Play along", "Jump to the solo", "Slow it down", "Loop the hard bars", "Now a song of yours"].entries()) {
    await expect(tour).toContainText(`Step ${String(step + 1)} of 5`);
    await expect(tour.getByRole("heading")).toHaveText(name);
    await expect(page.locator(".tour-spot")).toBeVisible();
    // Every control works while the card shows.
    if (step === 1) await page.getByRole("button", { name: "Section Solo, bar 3" }).click();
    if (step === 1) expect(await withSession(page, (s) => s.play.getState().transport?.bar)).toBe(3);
    if (step < 4) await tour.getByRole("button", { name: "Next" }).click();
  }
  await tour.getByRole("button", { name: "Add a song" }).click();
  await expect(page).toHaveURL(/#\/library$/);
  await expect(tour).toHaveCount(0);
  await expect(page.locator('[data-part="open-song"]')).toContainText("Back to Amazing Grace");
  // The chord sheet has its own way in, also after it was deleted.
  await withSession(page, (s) => s.library.commands.deleteItem(s.library.getState().demo.sheet?.id ?? ""));
  await page.goto("/#/practice");
  await band.getByRole("button", { name: "Show me a chord sheet" }).click();
  await expect(page).toHaveURL(/#\/practice\/songs$/);
  await expect(page.locator("main")).toContainText("House of the Rising Sun");
  // Nothing open in the player: its address gives way to the songs.
  await withSession(page, (s) => s.library.commands.deleteItem(s.library.getState().demo.id));
  await page.goto("/#/play");
  await expect(page).toHaveURL(/#\/library$/);
});

test("a refresh draws the page as it was from its first frame: Practice is marked, and the songs have their place", async ({ page }) => {
  await openApp(page, { hash: "#/practice", fixtures: ["blues-12bar-bm"] });
  await page.addInitScript(() => {
    const frames: string[] = [];
    const look = (): void => {
      const band = document.querySelector("[data-part=song-band]");
      const box = band?.querySelector(".song-picture")?.getBoundingClientRect();
      const now = `${document.querySelector("nav [aria-current]")?.textContent ?? ""}, ${String(box?.width)} x ${String(box?.height)}, ${band?.textContent ?? ""}`;
      if (band !== null && !frames.includes(now)) frames.push(now);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    Object.assign(window, { frames });
  });
  await page.reload();
  await withSession(page, (s) => s.ready);
  await page.waitForTimeout(300);
  const frames = await page.evaluate(() => (window as unknown as { frames: string[] }).frames);
  expect(frames).toEqual([expect.stringMatching(/^Practice, .*All my songs/)]);
});

test("what was practiced is there to pick up again, the sound stops on the way out, and a drill of another kind goes to its page", async ({ page }) => {
  await openApp(page, { hash: "#/practice/scales" });
  await page.getByRole("button", { name: /^Start / }).click();
  await expect.poll(() => withSession(page, (s) => s.practice.getState().playing)).toBe("scale");
  await page.getByRole("link", { name: "All practice" }).click();
  await expect.poll(() => withSession(page, (s) => s.practice.getState().playing)).toBeNull();
  await expect(page.locator('[data-part="last"]')).toHaveText(["Last time: A minor pentatonic, box 1, 80 bpm"]);
  await page.getByRole("link", { name: "Metronome & Tuner", exact: true }).click();
  await page.goBack();
  await page.getByRole("group", { name: "Pick up again" }).getByRole("button", { name: /^A minor pentatonic/ }).click();
  await expect(page).toHaveURL(/#\/practice\/scales$/);
  await expect(page.locator(".explore-title")).toContainText("A minor pentatonic, box 1");
  // A chord that fits the scale is on the page for chords, and Back returns to the scale.
  await page.getByRole("button", { name: "Am7", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chords");
  await expect(page).toHaveURL(/#\/practice\/chords$/);
  await page.goBack();
  await expect(page.locator(".explore-title")).toContainText("A minor pentatonic, box 1");
});

test("the last day of practice is named with its things and the note, which is changed where it stands", async ({ page }) => {
  await openApp(page, { hash: "#/practice" });
  await withSession(page, (s) => void s.practice.commands.logSession(75, "Lesson"));
  await expect(page.locator('[data-part="last-time"]')).toContainText(/^Last time \w{3} \d{4}-\d{2}-\d{2}, 1 h 15 minLesson$/);
  await page.getByRole("button", { name: "Write a note for next time" }).click();
  await expect(page.getByLabel("Note for next time")).toBeFocused();
  await page.keyboard.type("Start at 60.");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Change your note" })).toBeFocused();
  await expect(page.locator('[data-part="note-line"]')).toContainText("Start at 60.");
  await page.getByRole("link", { name: "Progress", exact: true }).click();
  await expect(page.getByLabel("Note for next time")).toHaveValue("Start at 60.");
});

test("the link to a progression of your own opens an empty one: chords are added with a press, changed, played and saved", async ({ page }) => {
  await openApp(page, { hash: "#/practice" });
  await page.getByRole("link", { name: "Build a progression of your own" }).click();
  await expect(page).toHaveURL(/#\/practice\/progressions$/);
  await expect(page.getByText("Press a chord above to start")).toBeVisible();
  for (const name of ["Add G, I", "Add D, V", "Add Em, vi", "Add C, IV"]) await page.getByRole("button", { name, exact: true }).click();
  const names = page.locator('[data-part="chords"] [data-part="name"]');
  await expect(names).toHaveText(["G", "D", "Em", "C"]);
  await page.getByRole("button", { name: "Edit D, box 2" }).click();
  await page.getByRole("button", { name: "Move later" }).click();
  await page.getByRole("button", { name: /Increase/ }).click();
  await page.keyboard.press("Escape");
  await expect(names).toHaveText(["G", "Em", "D", "C"]);
  // The one after it takes the focus.
  await page.getByRole("button", { name: "Remove Em, box 2" }).click();
  await expect(page.getByRole("button", { name: "Remove D, box 2" })).toBeFocused();
  await page.getByRole("radiogroup", { name: "Key" }).getByRole("radio", { name: "A", exact: true }).click();
  await expect(names).toHaveText(["A", "E", "D"]);
  await page.getByRole("button", { name: "Play from bar 2, E, 2 bars" }).click();
  await expect(page.locator('[data-part="chords"] > li[aria-current]')).toContainText("Now");
  await page.getByRole("button", { name: /^(Stop|Pause) / }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.getByRole("link", { name: "All practice" }).click();
  await expect(page.getByRole("link", { name: "All 1 saved" })).toBeVisible();
});

test("Save updates the progression that was opened, and Save as new asks for the name of another", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 860 });
  await openApp(page);
  await withSession(page, (s) => {
    s.practice.commands.openTopic("progressions");
    s.practice.commands.save("Song from the car");
  });
  await page.goto("/#/practice/progressions");
  const title = page.locator("h2[data-part=drill-name]");
  const save = page.getByRole("button", { name: "Save", exact: true });
  const link = page.getByRole("link", { name: "In Saved practice" });
  await expect(title).toHaveText("Song from the car");
  await page.getByRole("button", { name: /^Add .*, vi$/ }).click();
  await expect(title).toHaveText("Song from the car");
  await save.click();
  await expect(link).toBeFocused();
  await expect(page.locator(".op-toast p")).toContainText("Updated Song from the car");
  await page.getByRole("button", { name: /^Undo/ }).click();
  await page.getByRole("button", { name: "Save as new" }).click();
  const form = page.getByRole("form", { name: "Save as new" });
  await expect(form.getByRole("textbox", { name: "Name" })).toHaveValue("Song from the car 2");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await page.getByRole("button", { name: "Save as new" }).click();
  await page.keyboard.type("With one more");
  await page.keyboard.press("Enter");
  await expect(title).toHaveText("With one more");
  await expect(link).toBeFocused();
  // Both are in the menu, and the first one is as it was.
  await page.getByRole("combobox", { name: "More progressions" }).selectOption({ label: "Song from the car" });
  await expect(title).toHaveText("Song from the car");
  await expect(page.locator("[data-part=chords] [data-part=name]")).toHaveCount(3);
});

test("the pages for beginners: a box puts its chord on the neck, the strum goes on with it, and a first song plays", async ({ page }) => {
  await openApp(page, { hash: "#/practice" });
  await page.getByRole("link", { name: "First chords", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("First chords");
  await expect(page.locator(".basics-chord")).toHaveCount(13);
  const name = page.locator("[data-part=drill-name]");
  const box = (chord: string) => page.locator(".basics-chord").filter({ has: page.getByText(chord, { exact: true }) });
  await box("C").click();
  await expect(name).toHaveText("C major");
  await expect(box("C")).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /^Start/ }).click();
  await box("F full").click();
  await expect(name).toHaveText("F major, the full bar");
  await expect(page.getByRole("button", { name: /^(Stop|Pause)/ })).toBeVisible();
  await page.goto("/#/practice/first-songs");
  await page.getByRole("link", { name: "Practice Clementine" }).click();
  await expect(page).toHaveURL(/first-songs\/clementine$/);
  await page.getByRole("button", { name: /^Start/ }).click();
  await expect(page.locator(".basics-main")).toContainText("Now");
  // The full page of chords is as it was left.
  await page.goto("/#/practice/chords");
  await expect(page.getByRole("button", { name: /^Start/ })).toBeVisible();
});

test("the tuner plays a tone until it is stopped, without asking for the microphone", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => ((window as unknown as { asked: boolean }).asked = true, Promise.reject(new DOMException("no", "NotAllowedError")));
  });
  await openApp(page, { hash: "#/practice/metronome" });
  await page.getByRole("button", { name: "Tuner" }).click();
  await page.getByRole("button", { name: "String 5, A", exact: true }).click();
  await expect(page.locator("[data-part=tuner-tone]")).toHaveText("Match your A string to this");
  await page.getByRole("button", { name: "Stop the tone" }).click();
  await expect(page.locator("[data-part=tuner-tone]")).toHaveText("Press a string to hear it");
  expect(await page.evaluate(() => "asked" in window)).toBe(false);
  await page.getByRole("button", { name: "Listen to my guitar" }).click();
  await expect(page.locator("[data-part=tuner]").getByRole("alert")).toContainText("The tones above work without it.");
});
