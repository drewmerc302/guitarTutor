/**
 * Opens the app for a browser test, with fixtures already in its library. The
 * page's own session is reached through the dev server's modules, so the app
 * needs no hook for tests.
 */

import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import type { Session, Topic } from "../../src/session/types";

/** Runs `body` in the page with the app's session. `body` is sent as text: it may use only its two parameters. */
export async function withSession<T, A = undefined>(page: Page, body: (session: Session, arg: A) => T | Promise<T>, arg?: A): Promise<T> {
  const argument = arg === undefined ? "undefined" : JSON.stringify(arg);
  return page.evaluate<T>(`import("/src/app/session.ts").then((m) => (${body.toString()})(m.appSession(), ${argument}))`);
}

export interface OpenOptions {
  /** Address to end on, `#/library` when left out. */
  hash?: string;
  /** Show the short window's notice (CX-08) where the window is short, as on a device's first visit. Left out, it has been answered, so that a test of a short window sees the screen alone. */
  notice?: boolean;
  /** Keep the demo piece that ships with the app (UX-05a). Left out, it is as if it was deleted, so that a test starts from an empty Library. */
  demo?: boolean;
  /** Keep the chord sheet that ships with it as well. */
  demoSheet?: boolean;
  /** Folders of v2/fixtures to import first; each goes through the real import worker and the browser's storage. */
  fixtures?: readonly string[];
}

/** Opens the app and returns the library ids of the fixtures, in order. */
export async function openApp(page: Page, { hash = "#/library", fixtures = [], demo = false, demoSheet = false, notice = false }: OpenOptions = {}): Promise<string[]> {
  // Before the page's own scripts: the app reads it when it starts.
  if (!demoSheet) await page.addInitScript(() => localStorage.getItem("guitar-tutor-subject-demo-sheet") ?? localStorage.setItem("guitar-tutor-subject-demo-sheet", "gone"));
  if (!demo) await page.addInitScript(() => localStorage.getItem("guitar-tutor-subject-demo") ?? localStorage.setItem("guitar-tutor-subject-demo", "gone"));
  if (!notice) await page.addInitScript(() => localStorage.getItem("guitar-tutor-subject-short-notice") ?? localStorage.setItem("guitar-tutor-subject-short-notice", "done"));
  await page.goto("/#/library");
  await settle(page);
  const ids: string[] = [];
  for (const name of fixtures) {
    const text = readFileSync(new URL(`../../../../fixtures/${name}/source.atex`, import.meta.url), "utf8");
    ids.push(
      await withSession(
        page,
        async (session, file) => {
          const { commands } = session.library;
          const read = await commands.importFile(new File([file.text], `${file.name}.atex`));
          if (!read.ok) throw new Error(`${file.name}: ${read.message}`);
          const added = await commands.acceptImport();
          if (!added.ok || added.id === undefined) throw new Error(`${file.name}: ${added.ok ? "no id" : added.message}`);
          return added.id;
        },
        { name, text },
      ),
    );
  }
  if (hash !== "#/library") await page.goto(`/${hash}`);
  return ids;
}

/** Waits for the saved library; the dev server may reload the page once while it finds dependencies, so retry then. */
async function settle(page: Page): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await withSession(page, (session) => session.ready);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return;
    } catch (error) {
      if (!/Execution context was destroyed/.test(String(error)) || attempt >= 4) throw error;
      await page.waitForLoadState("load").catch(() => undefined);
    }
  }
}

/** Goes to a page of Practice by its address, as a card of the hub does. */
export async function goTopic(page: Page, topic: Topic): Promise<void> {
  await page.evaluate((t) => void (window.location.hash = `#/practice/${t}`), topic);
  await page.locator(`[data-topic="${topic}"]`).waitFor();
}
