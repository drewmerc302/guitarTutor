import { expect, test, type Page } from "@playwright/test";
import { SONG } from "../test/play/support/pieces";
import { openApp, withSession } from "./support/app";
import { clippedText, overlaps, sideways, smallTargets } from "./support/layout";

/**
 * Every screen at every size (WP-57): nothing cut off, nothing over anything
 * else, targets large enough to hit, no scrolling sideways, and on Play the
 * neck, the tab and the transport in the window together while it plays. Judged
 * on a real song (chords, fast sixteenths, bends, a long title, two tracks), and
 * on the seven-string fixture and a left-handed neck.
 */
test.use({ deviceScaleFactor: 1 });

const SNAPSHOT = { animations: "disabled", maxDiffPixels: 150 } as const;

type Size = { width: number; height: number };
const size = (width: number, height: number): Size => ({ width, height });
const named = (s: Size): string => `${String(s.width)}x${String(s.height)}`;

/** Stand and Desk, the tablets and half a laptop screen between them, and the owner's window. */
const LARGE = [size(768, 1024), size(820, 1180), size(1024, 600), size(1180, 820), size(1440, 900), size(1920, 1080), size(1889, 1449), size(2560, 1440)];
/** The sizes at which neck, tab and transport are in the window together while it plays. */
const TOGETHER = new Set(["768x1024", "820x1180", "1024x600", "1180x820", "1440x900", "1920x1080", "1889x1449", "2560x1440"]);

/** Imports a piece and returns its id; the app is open on the Library. */
async function addPiece(page: Page, piece: { name: string; text: string } = SONG): Promise<string> {
  return withSession(
    page,
    async (s, file) => {
      const read = await s.library.commands.importFile(new File([file.text], `${file.name}.atex`));
      if (!read.ok) throw new Error(read.message);
      const added = await s.library.commands.acceptImport();
      if (!added.ok || added.id === undefined) throw new Error("not added");
      return added.id;
    },
    piece,
  );
}

/** Opens the piece in the player at a bar, paused, with the toast gone. */
async function openPlay(page: Page, id: string, bar = 6): Promise<void> {
  await withSession(page, (s) => s.shell.commands.openScreen("play"));
  expect(await withSession(page, (s, item) => s.play.commands.openItem(item), id)).toEqual({ ok: true });
  await withSession(page, (s, b) => s.play.commands.seekBar(b), bar);

  await withSession(page, (s) => s.shell.commands.dismissToast());
  await expect(page.locator(".play:not(.play-idle)")).toBeVisible();
  await page.waitForTimeout(150);
}

async function startPlaying(page: Page): Promise<void> {
  await withSession(page, (s) => s.play.commands.play());
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await page.waitForTimeout(400);
}

async function stopPlaying(page: Page): Promise<void> {
  await withSession(page, (s) => s.play.commands.pause());
}

async function openScreen(page: Page, screen: "explore" | "practice" | "library"): Promise<void> {
  await withSession(page, (s, name) => s.shell.commands.openScreen(name), screen);
  await withSession(page, (s) => s.shell.commands.dismissToast());
  await page.waitForTimeout(200);
}

/** A box in the window, or null where nothing is drawn. */
async function boxOf(page: Page, selector: string): Promise<{ top: number; bottom: number; left: number; right: number; width: number; height: number } | null> {
  return page.evaluate((q) => {
    const el = document.querySelector(q);
    if (el === null) return null;
    const b = el.getBoundingClientRect();
    return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, width: b.width, height: b.height };
  }, selector);
}

/** Whether the box is wholly inside the window as it is scrolled now. */
async function inWindow(page: Page, selector: string): Promise<boolean> {
  const b = await boxOf(page, selector);
  const { w, h } = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
  return b !== null && b.width > 0 && b.top >= -0.5 && b.left >= -0.5 && b.bottom <= h + 0.5 && b.right <= w + 0.5;
}

/** What every screen must be at every size. */
async function expectSound(page: Page, where: string, least = 44): Promise<void> {
  expect(await sideways(page), `${where}: no scrolling sideways`).toBeLessThanOrEqual(0);
  expect(await clippedText(page, ".shell-main"), `${where}: no text cut`).toEqual([]);
  expect(await smallTargets(page, ".shell-main", least), `${where}: targets of ${String(least)} px`).toEqual([]);
}

const PLAY_REGIONS = [".play-head", ".play-ribbon", ".play-form", ".play-lens", ".play-neck", ".play-transport", ".play-inspector"];
const EXPLORE_REGIONS = [".explore-rail", ".explore-neck-area", ".explore-band", ".explore-inspector"];

/** The board of the neck on Play: the whole drawing along, the outer strings across. */
async function playShape(page: Page): Promise<{ ratio: number; height: number; bottom: number; transportTop: number }> {
  return page.evaluate(() => {
    const neck = document.querySelector("svg[data-neck]")?.getBoundingClientRect();
    const transport = document.querySelector(".play-transport")?.getBoundingClientRect();
    if (neck === undefined || transport === undefined) throw new Error("no neck or transport");
    return { ratio: neck.width / (neck.height - 64), height: neck.height, bottom: neck.bottom, transportTop: transport.top };
  });
}

/** The top bar (UX-02a): one row of 60 px at every width on every screen, also at 200% text, never wrapped and never cut. */
test.describe("the top bar at every size", () => {
  // 800 to 1000 and 1280 to 2000 are where 200% text once left the bar short of room (a11y-ux2 finding 3): measured, nothing clips.
  const WIDTHS = [320, 360, 390, 430, 568, 667, 768, 800, 844, 900, 960, 1000, 1024, 1180, 1280, 1440, 1600, 1889, 2000, 2560];
  for (const width of WIDTHS) {
    for (const text of ["100%", "200%"] as const) {
      test(`${String(width)} wide at ${text} text: one row, 60 px, on every screen, with every place reachable`, async ({ page }) => {
        await page.setViewportSize({ width, height: width < 700 ? 844 : 900 });
        await openApp(page);
        if (text === "200%") await page.addStyleTag({ content: "html { font-size: 200%; }" });
        for (const screen of ["explore", "practice", "play", "library"]) {
          await page.evaluate((n) => void (window.location.hash = `#/${n}`), screen);
          await expect(page).toHaveURL(new RegExp(`#/${screen}$`));
          const bar = await page.locator(".shell-top").evaluate((el) => {
            const r = el.getBoundingClientRect();
            const kids = [...el.querySelectorAll<HTMLElement>("a, button, span")].map((k) => k.getBoundingClientRect());
            return { height: r.height, top: r.top, outside: kids.filter((k) => k.width > 0 && (k.right > r.right + 1 || k.left < r.left - 1)).length, sideways: el.scrollWidth > el.clientWidth + 1, rows: new Set(kids.filter((k) => k.height > 0).map((k) => Math.round(k.top / 4))).size };
          });
          expect(bar.height, `${screen}: height`).toBe(60);
          expect(bar.top, `${screen}: it does not shift`).toBe(0);
          expect(bar.outside, `${screen}: nothing outside the bar`).toBe(0);
          expect(bar.sideways, `${screen}: nothing sideways`).toBe(false);
          expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), `${screen}: the page does not scroll sideways`).toBe(false);
          // Every place and Settings can be reached: on a phone the places are the bottom bar.
          for (const place of ["Explore", "Practice", "Play", "Library"]) await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: place })).toBeVisible();
          await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
        }
      });
    }
  }
});

/** The phone strip names the screen, and the name is whole at 320 px with 200% text (a11y-ux2 finding 4). */
test("the phone strip's screen name is not cut off at 320 wide with 200% text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openApp(page);
  await page.addStyleTag({ content: "html { font-size: 200%; }" });
  for (const screen of ["explore", "practice", "library"]) {
    await page.evaluate((n) => void (window.location.hash = `#/${n}`), screen);
    await expect(page).toHaveURL(new RegExp(`#/${screen}$`));
    const title = await page.locator(".shell-title").evaluate((el) => ({ cut: el.scrollWidth - el.clientWidth, text: el.textContent }));
    expect(title.cut, `${screen}: the name "${title.text ?? ""}" is whole`).toBeLessThanOrEqual(0);
    await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
  }
});

test.describe("large windows: Stand, Desk and the tablets", () => {
  for (const s of LARGE) {
    test(`every screen at ${named(s)}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(s);
      await openApp(page);
      const id = await addPiece(page);
      const desk = s.width >= 1280;

      // Play, paused and playing.
      await openPlay(page, id);
      await expectSound(page, "Play");
      expect(await smallTargets(page, ".play-transport", 56), "the transport is for a hand off the strings: 56 px").toEqual([]);
      // Where the window is too low for all of Play the page scrolls, and the transport docked to the bottom of the window lies over what is scrolled under it: it is looked at where the transport is in its own place.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      expect(await overlaps(page, PLAY_REGIONS), "Play: nothing over anything else").toEqual([]);
      await page.evaluate(() => window.scrollTo(0, 0));
      const shape = await playShape(page);
      if (shape.height > 281) expect(shape.ratio, "the neck is a fretboard: 4 to 1, unless the markers need it higher").toBeGreaterThanOrEqual(4 - 0.02);
      expect(shape.ratio <= 4.06 || shape.transportTop - shape.bottom <= 12 || shape.height <= 281, `and no flatter than that where there is room: ${JSON.stringify(shape)}`).toBe(true);
      await expect(page.locator(".play-inspector")).toHaveCount(desk ? 1 : 0);
      await startPlaying(page);
      if (TOGETHER.has(named(s))) {
        for (const part of ["svg[data-neck]", ".op-ribbon", ".play-transport"]) expect(await inWindow(page, part), `${part} is in the window while it plays`).toBe(true);
      }
      // A window as low as a tablet on its side: the transport is one row, with nothing kept in it for what is put away while it plays.
      if (s.height <= 720) expect((await boxOf(page, ".play-transport"))?.height ?? 0, "the transport is one row").toBeLessThanOrEqual(90);
      expect(await clippedText(page, ".play"), "Play, playing: no text cut").toEqual([]);
      await stopPlaying(page);

      // Explore.
      await openScreen(page, "explore");
      await expectSound(page, "Explore");
      expect(await overlaps(page, EXPLORE_REGIONS), "Explore: nothing over anything else").toEqual([]);
      if (s.width < 900) {
        // An upright tablet: the lens choices, the neck and the position in one column, the shell's bar over them in rows. What is under the position may be scrolled to; the neck and the position buttons are in the window together.
        for (const part of [".explore-neck-area", ".explore-positions"]) expect(await inWindow(page, part), `${part} is in the window`).toBe(true);
      } else expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), "Explore fits the window down").toBeLessThanOrEqual(s.height < 700 ? 400 : 0);
      await expect(page.locator(".explore-inspector")).toHaveCount(desk ? 1 : 0);

      // Practice and Library: text and forms keep to a measure that can be read.
      for (const screen of ["practice", "library"] as const) {
        await openScreen(page, screen);
        await expectSound(page, screen);
        const widest = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".shell-main > * > *")].map((e) => e.getBoundingClientRect().width)));
        expect(widest, `${screen}: no wider than 80 rem`).toBeLessThanOrEqual(1280 + 0.5);
      }

      // Settings: a sheet of its own width.
      await page.getByRole("button", { name: "Settings" }).click();
      const sheet = page.getByRole("dialog", { name: "Settings" });
      await expect(sheet).toBeVisible();
      expect((await sheet.boundingBox())?.width ?? 0, "the settings sheet keeps to a measure").toBeLessThanOrEqual(720);
      expect(await sheet.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    });
  }
});

test.describe("a desk composes the window: a larger tab, an inspector, and no empty paper that looks like a mistake", () => {
  for (const s of [size(1440, 900), size(1920, 1080), size(1889, 1449), size(2560, 1440)]) {
    test(`Play at ${named(s)}: header, tab, neck and transport fill the window, one under another, with the inspector beside the tab`, async ({ page }) => {
      await page.setViewportSize(s);
      await openApp(page);
      await openPlay(page, await addPiece(page));
      const parts = await page.evaluate(() =>
        [".play-head", ".play-top", ".play-neck", ".play-transport"].map((q) => {
          const b = document.querySelector(q)?.getBoundingClientRect();
          return { q, top: b?.top ?? -1, bottom: b?.bottom ?? -1 };
        }),
      );
      for (let i = 1; i < parts.length; i++) {
        const [a, b] = [parts[i - 1], parts[i]];
        expect((b?.top ?? 0) - (a?.bottom ?? 0), `${a?.q} to ${b?.q}`).toBeLessThanOrEqual(16);
      }
      expect(Math.abs((parts[3]?.bottom ?? 0) - s.height), "the transport is at the bottom of the window").toBeLessThanOrEqual(2);
      // The neck is the shape and no higher: the drawing fills its region, and the tab takes what is left.
      const neck = await boxOf(page, "svg[data-neck]");
      const region = await boxOf(page, ".play-neck");
      expect((region?.height ?? 0) - (neck?.height ?? 0), "no paper under the neck").toBeLessThanOrEqual(12);
      const ribbon = await boxOf(page, ".op-ribbon");
      if (s.height >= 1080) expect(ribbon?.height ?? 0, "the tab is larger on a tall window").toBeGreaterThan(250);
      const inspector = await boxOf(page, ".play-inspector");
      expect(inspector?.left ?? 0, "the inspector is on the right of the tab").toBeGreaterThanOrEqual((ribbon?.right ?? 0) - 1);
      await expect(page.locator(".play-inspector")).toContainText(await withSession(page, (x) => x.play.getState().lens?.title ?? "no lens"));
    });

    test(`Explore at ${named(s)}: the neck, as much of it as fits up to the whole, the lens in an inspector, and the page used`, async ({ page }) => {
      await page.setViewportSize(s);
      await openApp(page, { hash: "#/explore" });
      await page.waitForTimeout(200);
      // A position shows the frets round it at about 120 pixels each, as the owner saw them (12 at 1889 by 1449); a lens across the neck shows all of it, without scrolling sideways (04 section 3, "Shape", 2026-12-21).
      const box = await withSession(page, (x) => x.explore.getState().neck.frets);
      expect(box.hiFret - box.loFret, "more frets than the position").toBeGreaterThanOrEqual(8);
      expect(await page.locator(".explore-neck").evaluate((el) => el.scrollWidth - el.clientWidth), "without scrolling sideways").toBeLessThanOrEqual(0);
      await page.getByRole("radio", { name: "Intervals", exact: true }).check();
      await page.waitForTimeout(150);
      const whole = await withSession(page, (x) => x.explore.getState().neck.frets);
      expect([whole.loFret, whole.hiFret], "the whole neck").toEqual([0, 24]);
      expect(await page.locator(".explore-neck").evaluate((el) => el.scrollWidth - el.clientWidth), "the whole neck without scrolling sideways").toBeLessThanOrEqual(0);
      await page.getByRole("radio", { name: "Scale", exact: true }).check();
      await page.waitForTimeout(150);
      const inspector = await boxOf(page, ".explore-inspector");
      const area = await boxOf(page, ".explore-neck-area");
      expect(inspector, "an inspector").not.toBeNull();
      expect(inspector?.left ?? 0, "on the right").toBeGreaterThan((area?.left ?? 0) + (area?.width ?? 0) / 2);
      await expect(page.locator(".explore-inspector").getByRole("heading", { level: 2 })).toHaveText(await withSession(page, (x) => x.explore.getState().title));
      const bottom = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".explore > *")].map((e) => e.getBoundingClientRect().bottom)));
      // The neck keeps the shape of a fretboard and gives the height back (04 section 3, 2026-12-21): on a tall desk what is under it is paper, but the screen still reaches past the middle of the window.
      expect(bottom, "the page is used: what is on it reaches past the middle of the window").toBeGreaterThanOrEqual(0.5 * s.height);
      if (s.height >= 1200) {
        // A tall desk sets what is read round the neck larger (WP-57 round 2): it reaches down two thirds of the window, and the neck is no higher for it.
        expect(bottom, "a tall desk: two thirds of the window").toBeGreaterThanOrEqual(0.62 * s.height);
        const neck = await boxOf(page, "svg[data-neck]");
        expect((neck?.width ?? 0) / ((neck?.height ?? 1) - 64), "the neck keeps the shape of a fretboard").toBeGreaterThanOrEqual(4 - 0.05);
      }
    });
  }

  test("a tap on the larger tab plays from the note under it", async ({ page }) => {
    await page.setViewportSize(size(1889, 1449));
    await openApp(page);
    await openPlay(page, await addPiece(page), 2);
    const scale = await page.locator(".op-ribbon").evaluate((el) => el.getBoundingClientRect().width / el.clientWidth);
    expect(scale, "the tab is drawn larger").toBeGreaterThan(1.2);
    const before = await withSession(page, (x) => x.play.frame.get()?.tick ?? 0);
    // A note well ahead of the playhead.
    const target = await page.evaluate(() => {
      const playhead = document.querySelector(".op-ribbon-playhead")?.getBoundingClientRect().left ?? 0;
      const ribbon = document.querySelector(".op-ribbon")?.getBoundingClientRect();
      const notes = [...document.querySelectorAll('.op-ribbon [data-part="fret"]')]
        .map((g) => g.getBoundingClientRect())
        .filter((b) => b.width > 0 && b.left > playhead + 0.4 * ((ribbon?.right ?? 0) - playhead) && b.right < (ribbon?.right ?? 0) - 10);
      const b = notes[0];
      return b === undefined ? null : { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    });
    expect(target).not.toBeNull();
    await page.mouse.click(target?.x ?? 0, target?.y ?? 0);
    // The playhead goes to that note: well ahead of where it was, a beat or more.
    await expect.poll(() => withSession(page, (x) => x.play.frame.get()?.tick ?? 0)).toBeGreaterThanOrEqual(before + 960);
  });

  test("the pictures at 1440 by 900", async ({ page }) => {
    await page.setViewportSize(size(1440, 900));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    await expect(page).toHaveScreenshot("play-1440x900.png", SNAPSHOT);
    await openScreen(page, "explore");
    await expect(page).toHaveScreenshot("explore-1440x900.png", SNAPSHOT);
  });

  test("frames per second while playing at 1920 by 1080", async ({ page }, info) => {
    await page.setViewportSize(size(1920, 1080));
    await openApp(page);
    await openPlay(page, await addPiece(page), 1);
    await startPlaying(page);
    const fps = await framesPerSecond(page);
    await stopPlaying(page);
    info.annotations.push({ type: "fps", description: `1920x1080: ${fps.toFixed(1)}` });
    expect(fps).toBeGreaterThanOrEqual(50);
  });
});

test.describe("Stage and the head at the sizes of a stand and a desk", () => {
  test("Stage at 1180 by 820: when the next chord comes is said on one line", async ({ page }) => {
    await page.setViewportSize(size(1180, 820));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    await withSession(page, (s) => s.play.commands.toggleStage());
    const when = page.locator(".op-card-next .op-card-when");
    await expect(when).toContainText("Next,");
    const lines = await when.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top))).size;
    });
    expect(lines, "one line").toBe(1);
    // The card is no wider than it was: 17 rem, its padding and its rule.
    expect((await boxOf(page, ".op-card-next"))?.width ?? 0).toBeLessThanOrEqual(17 * 16 + 24 + 5);
  });

  test("the head at 1440 by 900: the artist has room to be read, and chord names in the form and the track are whole", async ({ page }) => {
    await page.setViewportSize(size(1440, 900));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    const artist = await boxOf(page, ".play-head-title p");
    expect(artist?.width ?? 0, "the artist keeps 8 rem at the least").toBeGreaterThanOrEqual(8 * 16 - 1);
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll(".play-form-chord, .play-head-actions .op-button")].filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.textContent ?? ""),
    );
    expect(cut, "nothing in the form or the head's buttons is cut").toEqual([]);
  });
});

test.describe("seven strings and a left hand on a large window", () => {
  for (const s of [size(1180, 820), size(1920, 1080)]) {
    for (const hand of ["right", "left"] as const) {
      test(`seven strings, ${hand}-handed, at ${named(s)}`, async ({ page }) => {
        await page.setViewportSize(s);
        const [id = ""] = await openApp(page, { fixtures: ["seven-string"] });
        if (hand === "left") await withSession(page, (x) => x.shell.commands.setHandedness("left"));
        await openPlay(page, id, 1);
        await expectSound(page, "Play");
        expect(await overlaps(page, PLAY_REGIONS)).toEqual([]);
        await startPlaying(page);
        for (const part of ["svg[data-neck]", ".op-ribbon", ".play-transport"]) expect(await inWindow(page, part), part).toBe(true);
        await stopPlaying(page);
        await openScreen(page, "explore");
        await expectSound(page, "Explore");
        expect(await overlaps(page, EXPLORE_REGIONS)).toEqual([]);
      });
    }
  }
});

/** Fret numbers of the tab on the same string closer than 4 px, as they are drawn now (the figures, not the paper cut out round them): the line shows between two that do not touch. */
async function touchingGlyphs(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const glyphs = [...document.querySelectorAll('.op-ribbon [data-part="fret"]')].map((g) => ({ s: g.getAttribute("data-string"), b: (g.querySelector("text") ?? g).getBoundingClientRect() })).filter((g) => g.b.width > 0);
    const found: string[] = [];
    for (let i = 0; i < glyphs.length; i++)
      for (let j = i + 1; j < glyphs.length; j++) {
        const a = glyphs[i];
        const b = glyphs[j];
        if (a === undefined || b === undefined || a.s !== b.s) continue;
        const x = Math.min(a.b.right, b.b.right) - Math.max(a.b.left, b.b.left);
        if (x > -4) found.push(`string ${a.s ?? ""}: ${Math.round(a.b.left)} and ${Math.round(b.b.left)}`);
      }
    return found;
  });
}

/** Fret numbers of the tab cut by its ends: one that runs past an end must lie in the paper that fades the page out there. */
async function cutAtEnds(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ribbon = document.querySelector(".op-ribbon");
    if (ribbon === null) return ["no tab"];
    const box = ribbon.getBoundingClientRect();
    const scale = box.width / Math.max(1, (ribbon as HTMLElement).offsetWidth);
    const fade = getComputedStyle(ribbon, "::after").backgroundImage.includes("gradient") ? 28 * scale : 0;
    return [...ribbon.querySelectorAll('[data-part="fret"] text')]
      .map((t) => ({ text: t.textContent ?? "", b: t.getBoundingClientRect() }))
      .filter(({ b }) => b.width > 0 && b.right > box.left && b.left < box.right)
      .filter(({ b }) => (b.right > box.right + 0.5 && b.left < box.right - fade) || (b.left < box.left - 0.5 && b.right > box.left + fade))
      .map(({ text, b }) => `${text} at ${String(Math.round(b.left))} to ${String(Math.round(b.right))}`);
  });
}

/** The circles of the neck (markers, their rings, what is left of a note) and how near each comes to a line: the window's sides and the foot of the shell's bar. */
async function ringRoom(page: Page): Promise<{ sides: number; rule: number }> {
  return page.evaluate(() => {
    const circles = [...document.querySelectorAll("svg[data-neck] circle")].map((c) => c.getBoundingClientRect()).filter((b) => b.width > 0);
    const rule = document.querySelector(".shell-top")?.getBoundingClientRect().bottom ?? 0;
    return {
      sides: Math.min(...circles.map((b) => Math.min(b.left, window.innerWidth - b.right))),
      rule: Math.min(...circles.map((b) => b.top - rule)),
    };
  });
}

/** The upright neck as drawn: the frets in view, how long each is, how far apart the strings are (markers are drawn no smaller than 28 and 36 px where both are 34 and 46 or more). */
async function uprightNeck(page: Page): Promise<{ frets: number; fret: number; spacing: number }> {
  const neck = await withSession(page, (x) => x.play.frame.get()?.neck ?? null);
  if (neck === null) throw new Error("no neck");
  return page.evaluate((n) => {
    const svg = document.querySelector("svg[data-neck]");
    const box = svg?.getBoundingClientRect() ?? { width: 0, height: 0 };
    // The frets drawn: from the nut, or from the wire before the first fret in view.
    const frets = n.frets.hiFret - n.frets.loFret + (n.nut === null ? 1 : 0);
    return {
      frets,
      // Along: the drawing less the nut end (98) and the bridge end (28).
      fret: (box.height - 126) / Math.max(1, frets),
      // Across: the drawing less the fret numbers (44) and the padding (12).
      spacing: (box.width - 56) / n.strings,
    };
  }, neck as { frets: { loFret: number; hiFret: number }; nut: unknown; strings: number });
}

test.describe("a phone held upright", () => {
  // At 360 by 780 the three do not fit: 10 frets of 34 px, the transport in two rows and the tab at half size are 47 px more than the window leaves (see the report of WP-57).
  for (const s of [size(390, 844), size(430, 932)]) {
    test(`every screen at ${named(s)}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(s);
      await openApp(page);
      const id = await addPiece(page);
      await openPlay(page, id);
      await expectSound(page, "Play");
      await startPlaying(page);
      // While it plays: the tab, the upright neck and the transport in the window together, the transport above the bar of places, with no scrolling.
      for (const part of ["svg[data-neck]", ".op-ribbon", ".play-transport"]) expect(await inWindow(page, part), `${part} is in the window while it plays`).toBe(true);
      const transport = await boxOf(page, ".play-transport");
      const bar = await boxOf(page, ".shell-bottom");
      expect(transport?.bottom ?? 0, "the transport is above the bar of places").toBeLessThanOrEqual((bar?.top ?? 0) + 1);
      const neck = await uprightNeck(page);
      expect(neck.frets, "the camera keeps 10 frets").toBeGreaterThanOrEqual(10);
      expect(neck.fret, "each fret is long enough for a marker").toBeGreaterThanOrEqual(34);
      expect(neck.spacing, "the strings are far enough apart for a marker").toBeGreaterThanOrEqual(46);
      expect(await touchingGlyphs(page), "fast sixteenths never touch in the tab").toEqual([]);
      expect(await cutAtEnds(page), "no fret number cut by an end of the tab").toEqual([]);
      expect(await smallTargets(page, ".play-transport", 44)).toEqual([]);
      await stopPlaying(page);
      await expectSound(page, "Play, paused");
      // Paused at bar 6 a note sounds on the first string: its rings keep clear of the side of the window.
      expect(await touchingGlyphs(page), "paused: fast sixteenths never touch in the tab").toEqual([]);
      expect(await cutAtEnds(page), "paused: no fret number cut by an end of the tab").toEqual([]);
      expect((await ringRoom(page)).sides, "the rings of the neck keep 16 px from the side of the window").toBeGreaterThanOrEqual(16);

      // Explore: the neck and the position buttons together; the lens choices may fold.
      await openScreen(page, "explore");
      await expectSound(page, "Explore");
      for (const part of [".explore-neck", ".explore-positions"]) expect(await inWindow(page, part), `${part} is in the window`).toBe(true);
      expect(await overlaps(page, EXPLORE_REGIONS)).toEqual([]);

      for (const screen of ["practice", "library"] as const) {
        await openScreen(page, screen);
        await expectSound(page, screen);
      }
    });
  }

  for (const hand of ["right", "left"] as const) {
    test(`seven strings, ${hand}-handed, at 390x844`, async ({ page }) => {
      await page.setViewportSize(size(390, 844));
      const [id = ""] = await openApp(page, { fixtures: ["seven-string"] });
      if (hand === "left") await withSession(page, (x) => x.shell.commands.setHandedness("left"));
      await openPlay(page, id, 1);
      await expectSound(page, "Play");
      await startPlaying(page);
      for (const part of ["svg[data-neck]", ".op-ribbon", ".play-transport"]) expect(await inWindow(page, part), part).toBe(true);
      expect((await uprightNeck(page)).spacing).toBeGreaterThanOrEqual(46);
      await stopPlaying(page);
      await openScreen(page, "explore");
      await expectSound(page, "Explore");
    });
  }

  test("the pictures at 390 by 844", async ({ page }) => {
    await page.setViewportSize(size(390, 844));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    await expect(page).toHaveScreenshot("play-390x844.png", SNAPSHOT);
    await openScreen(page, "explore");
    await expect(page).toHaveScreenshot("explore-390x844.png", SNAPSHOT);
  });

  test("frames per second while playing at 390 by 844", async ({ page }, info) => {
    await page.setViewportSize(size(390, 844));
    await openApp(page);
    await openPlay(page, await addPiece(page), 1);
    await startPlaying(page);
    const fps = await framesPerSecond(page);
    await stopPlaying(page);
    info.annotations.push({ type: "fps", description: `390x844: ${fps.toFixed(1)}` });
    expect(fps).toBeGreaterThanOrEqual(50);
  });
});

/** Where the transport is, whether it can be seen, and whether anything in it can take the focus. */
async function transportState(page: Page): Promise<{ seen: boolean; reachable: boolean }> {
  return page.evaluate(() => {
    const t = document.querySelector<HTMLElement>(".play-transport");
    if (t === null) return { seen: false, reachable: false };
    const style = getComputedStyle(t);
    const seen = style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.5;
    const reachable = t.closest("[inert]") === null && style.visibility !== "hidden" && style.display !== "none";
    return { seen, reachable };
  });
}

/** Presses Tab `times` times and gives every element that had the focus, as a selector of where it is. */
async function tabStops(page: Page, times: number): Promise<string[]> {
  const stops: string[] = [];
  for (let i = 0; i < times; i++) {
    await page.keyboard.press("Tab");
    stops.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (el === null) return "none";
        if (el.closest(".play-ribbon") !== null) return "ribbon";
        if (el.closest(".play-transport") !== null) return "transport";
        return el.tagName.toLowerCase();
      }),
    );
  }
  return stops;
}

test.describe("a phone on its side", () => {
  for (const s of [size(844, 390), size(667, 375)]) {
    test(`every screen at ${named(s)}`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize(s);
      await openApp(page);
      await openPlay(page, await addPiece(page));
      await expectSound(page, "Play");
      // The neck runs the full width, and the transport lies over it: the neck is not made smaller for it.
      const neck = await boxOf(page, "svg[data-neck]");
      expect(neck?.width ?? 0, "the neck runs the full width").toBeGreaterThanOrEqual(s.width - 20);
      expect(await inWindow(page, "svg[data-neck]"), "the neck is in the window").toBe(true);
      const transport = await boxOf(page, ".play-transport");
      expect(transport?.top ?? 0, "the transport lies over the neck").toBeLessThan(neck?.bottom ?? 0);
      expect(await inWindow(page, ".play-transport")).toBe(true);
      if (s.width === 844) {
        // It lies over the foot of the drawing, not over the fret numbers; and the ring of a note sounding on the first string keeps clear of the rule above.
        const numbers = await page.evaluate(() => Math.max(...[...document.querySelectorAll('svg[data-neck] [data-part="fret-number"]')].map((t) => t.getBoundingClientRect().bottom)));
        expect(numbers, "the fret numbers are above the transport").toBeLessThanOrEqual(transport?.top ?? 0);
        expect((await ringRoom(page)).rule, "the rings of the neck keep 8 px from the shell's rule").toBeGreaterThanOrEqual(8);
      }
      // The tab is out of sight until it is asked for, and a button asks for it.
      await expect(page.locator(".op-ribbon")).toBeHidden();
      await expect(page.getByRole("button", { name: "Show the tab" })).toBeVisible();
      for (const screen of ["explore", "practice", "library"] as const) {
        await openScreen(page, screen);
        await expectSound(page, screen);
      }
    });
  }

  test("the tab comes when it is asked for, by the button or a swipe down, and goes again", async ({ page }) => {
    await page.setViewportSize(size(844, 390));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    const neck = await boxOf(page, "svg[data-neck]");
    await page.getByRole("button", { name: "Show the tab" }).click();
    await expect(page.locator(".op-ribbon")).toBeVisible();
    expect(await inWindow(page, ".op-ribbon")).toBe(true);
    // Shown, it lies over the neck: nothing moves for it.
    expect(await boxOf(page, "svg[data-neck]")).toEqual(neck);
    await expect(page.getByRole("button", { name: "Hide the tab" })).toBeFocused();
    await page.getByRole("button", { name: "Hide the tab" }).click();
    await expect(page.locator(".op-ribbon")).toBeHidden();
    await expect(page.getByRole("button", { name: "Show the tab" })).toBeFocused();
    // A swipe down over the neck brings it too.
    const x = (neck?.left ?? 0) + (neck?.width ?? 0) / 2;
    const y = (neck?.top ?? 0) + 30;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 40, { steps: 4 });
    await page.mouse.move(x, y + 90, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator(".op-ribbon")).toBeVisible();
  });

  test("the transport goes after 3 seconds of playing, and comes back on a tap, a key or the focus; never while it has the focus", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(size(844, 390));
    await openApp(page);
    await openPlay(page, await addPiece(page), 1);
    const neck = await boxOf(page, "svg[data-neck]");
    await withSession(page, (s) => s.play.commands.play());
    await page.waitForTimeout(3500);
    expect(await transportState(page), "gone after 3 s of playing").toEqual({ seen: false, reachable: false });
    // Nothing moves when it goes.
    expect(await boxOf(page, "svg[data-neck]")).toEqual(neck);
    // While it is gone, Tab does not reach it, nor the tab that is out of sight.
    expect((await tabStops(page, 1))[0], "the first Tab does not go into the hidden transport").not.toBe("transport");
    // The focus came into the screen: the transport is back.
    await expect.poll(async () => (await transportState(page)).seen).toBe(true);
    // A tap on the neck brings it back.
    await page.locator("body").evaluate((el) => (document.activeElement as HTMLElement | null)?.blur?.() ?? el);
    await page.waitForTimeout(3500);
    expect((await transportState(page)).seen).toBe(false);
    await page.mouse.click((neck?.left ?? 0) + 200, (neck?.top ?? 0) + 60);
    await expect.poll(async () => (await transportState(page)).seen).toBe(true);
    // So does a key.
    await page.locator("body").evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
    await page.waitForTimeout(3500);
    expect((await transportState(page)).seen).toBe(false);
    await page.keyboard.press("Shift");
    await expect.poll(async () => (await transportState(page)).seen).toBe(true);
    // With the focus in it, it stays.
    await page.getByRole("button", { name: "Pause" }).focus();
    await page.waitForTimeout(3500);
    expect((await transportState(page)).seen, "it never goes while it has the focus").toBe(true);
    await stopPlaying(page);
  });

  test("with reduced motion the transport does not go by itself", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(size(844, 390));
    await openApp(page);
    await openPlay(page, await addPiece(page), 1);
    await withSession(page, (s) => s.play.commands.play());
    await page.waitForTimeout(3500);
    expect((await transportState(page)).seen).toBe(true);
    await stopPlaying(page);
  });

  test("nothing out of sight is reached with Tab", async ({ page }) => {
    await page.setViewportSize(size(844, 390));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    const stops = await tabStops(page, 40);
    expect(stops.filter((x) => x === "ribbon"), "the tab is out of sight, and so are its loop handles").toEqual([]);
  });

  test("the pictures at 844 by 390", async ({ page }) => {
    await page.setViewportSize(size(844, 390));
    await openApp(page);
    await openPlay(page, await addPiece(page));
    await expect(page).toHaveScreenshot("play-844x390.png", SNAPSHOT);
    await openScreen(page, "explore");
    await expect(page).toHaveScreenshot("explore-844x390.png", SNAPSHOT);
  });
});

test.describe("a message with 200% text", () => {
  for (const s of [size(390, 844), size(844, 390)]) {
    test(`wraps rather than being cut, and leaves the neck in sight, at ${named(s)}`, async ({ page }) => {
      await page.setViewportSize(s);
      await openApp(page);
      await openPlay(page, await addPiece(page));
      await page.addStyleTag({ content: "html { font-size: 200%; }" });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.getByRole("main").focus();
      await page.keyboard.press("ArrowUp");
      const toast = page.locator(".op-toast p");
      await expect(toast).toBeVisible();
      const seen = await page.evaluate(() => {
        // The message itself: the popover round it is the whole window, and lets every tap through.
        const p = document.querySelector(".op-toast p");
        const t = p?.getBoundingClientRect();
        const neck = document.querySelector("svg[data-neck]")?.getBoundingClientRect();
        if (t === undefined || p === null || neck === undefined) return null;
        const top = Math.max(t.top, neck.top);
        const bottom = Math.min(t.bottom, neck.bottom);
        const covered = Math.max(0, bottom - top) * Math.max(0, Math.min(t.right, neck.right) - Math.max(t.left, neck.left));
        return {
          cut: p.scrollWidth > p.clientWidth + 1 || p.scrollHeight > p.clientHeight + 1,
          inWindow: t.left >= -0.5 && t.right <= window.innerWidth + 0.5 && t.top >= -0.5 && t.bottom <= window.innerHeight + 0.5,
          neckSeen: 1 - covered / (neck.width * neck.height),
        };
      });
      expect(seen?.cut, "the message is not cut").toBe(false);
      expect(seen?.inWindow, "the message is in the window").toBe(true);
      expect(seen?.neckSeen ?? 0, "most of the neck is in sight").toBeGreaterThanOrEqual(0.6);
    });
  }
});

test.describe("turning the phone", () => {
  test("keeps the place, the loop, the lens and the focus, and the sound does not stop", async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize(size(390, 844));
    await openApp(page);
    await openPlay(page, await addPiece(page), 3);
    await withSession(page, (s) => s.play.commands.loopCurrentBar());
    await withSession(page, (s) => s.play.commands.play());
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: "Pause" }).focus();
    const before = await withSession(page, (s) => ({ tick: s.play.frame.get()?.tick ?? 0, loop: s.play.getState().transport?.loop ?? null, playing: s.play.getState().transport?.playing ?? false }));
    expect(before.playing).toBe(true);
    for (const turned of [size(844, 390), size(390, 844)]) {
      await page.setViewportSize(turned);
      await page.waitForTimeout(300);
      const after = await withSession(page, (s) => ({ tick: s.play.frame.get()?.tick ?? 0, loop: s.play.getState().transport?.loop ?? null, playing: s.play.getState().transport?.playing ?? false }));
      expect(after.playing, `still playing at ${named(turned)}`).toBe(true);
      expect(after.loop, `the same loop at ${named(turned)}`).toEqual(before.loop);
      expect(await page.evaluate(() => document.activeElement?.textContent ?? ""), `the focus stays on Pause at ${named(turned)}`).toBe("Pause");
    }
    await stopPlaying(page);
    // Every kind of control keeps the focus across a turn and back, wherever the turn puts it: the tab's place, a button, a stepper's button, a choice, the head, the form and the lens.
    const controls = [
      page.getByRole("slider", { name: "Position" }),
      page.getByRole("button", { name: "Play", exact: true }),
      page.getByRole("button", { name: "Increase speed" }),
      page.getByRole("radio", { name: "1 bar" }),
      page.getByRole("button", { name: "Decrease bar" }),
      page.getByRole("button", { name: /^Track:/ }),
      page.getByRole("button", { name: "Neck options" }),
      page.getByRole("button", { name: /^Bar 3,/ }),
      page.getByRole("checkbox", { name: "Stay on this shape" }),
    ];
    const lens = await withSession(page, (s) => s.play.getState().lens?.title ?? null);
    for (const control of controls) {
      await page.setViewportSize(size(390, 844));
      await page.waitForTimeout(200);
      await control.focus();
      await expect(control).toBeFocused();
      for (const turned of [size(844, 390), size(390, 844)]) {
        await page.setViewportSize(turned);
        await page.waitForTimeout(300);
        await expect(control, `${String(control)} keeps the focus at ${named(turned)}`).toBeFocused();
      }
    }
    expect(await withSession(page, (s) => s.play.getState().lens?.title ?? null), "the lens on Play is kept").toBe(lens);
    // The lens on Explore is kept too.
    await openScreen(page, "explore");
    await page.getByRole("radio", { name: "Chord", exact: true }).click();
    await page.setViewportSize(size(844, 390));
    await page.waitForTimeout(200);
    await expect(page.getByRole("radio", { name: "Chord", exact: true })).toBeChecked();
  });
});

/** Animation frames a second, over two seconds. */
async function framesPerSecond(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const start = performance.now();
        const tick = (now: number): void => {
          frames++;
          if (now - start < 2000) requestAnimationFrame(tick);
          else resolve((frames * 1000) / (now - start));
        };
        requestAnimationFrame(tick);
      }),
  );
}
