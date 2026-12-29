/** Helpers for rendering the Library screen to markup with a fake session. */

import type { ImportReport, ImportVM } from "@gt/contracts";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SessionProvider, type LibraryRow, type LibraryState } from "../../../src/session";
import { fakeSession, type FakeOptions, type FakeSession } from "../../session/fake";
import { all, parse, type Tag } from "../../neck/support/markup";

export interface Drawn {
  markup: string;
  tag: Tag;
  fake: FakeSession;
  /** Everything a reader would read, tags taken out. */
  text: string;
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'" };

const decode = (text: string): string => text.replace(/&(?:amp|lt|gt|quot|#x27);/g, (e) => ENTITIES[e] ?? e);

/** Markup as plain text. */
export const plain = (markup: string): string => decode(markup.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();

/** Renders `node` inside the session of a fake. */
export async function draw(node: ReactElement, options: FakeOptions = {}): Promise<Drawn> {
  const fake = await fakeSession(options);
  const markup = renderToStaticMarkup(createElement(SessionProvider, { session: fake.session }, node));
  return { markup, tag: parse(markup), fake, text: plain(markup) };
}

export const row = (i: number, patch: Partial<LibraryRow> = {}): LibraryRow => ({
  id: `item-${String(i)}`,
  kind: "song",
  title: `Song number ${String(i)}`,
  artist: `Artist ${String(i)}`,
  source: "Guitar Pro 5",
  bestBpm: null,
  lastPlayed: null,
  warning: false,
  ...patch,
});

const shelfOf = (rows: readonly LibraryRow[], count = rows.length): LibraryState["shelves"]["songs"] => ({ count, last: rows.slice(0, 3), sources: rows.filter((r) => r.demo !== true).map((r) => r.source) });

/** A library with these rows in it. */
export const listed = (rows: readonly LibraryRow[], patch: Partial<LibraryState> = {}): Partial<LibraryState> => ({
  status: "ready",
  rows,
  total: rows.length,
  shelves: { songs: shelfOf(rows.filter((r) => r.kind === "song"), patch.total), saved: shelfOf(rows.filter((r) => r.kind !== "song"), patch.total) },
  ...patch,
});

export const byName = (tag: Tag, name: string): Tag[] => all(tag, (t) => t.name === name);
export const byRole = (tag: Tag, role: string): Tag[] => all(tag, (t) => t.attrs.role === role);

/** What a button is called when it is read out: its aria-label, else its text. */
export const nameOf = (tag: Tag): string => decode(tag.attrs["aria-label"] ?? "") || plain(textIn(tag));
/** Everything a reader would read in . */
export const tagText = (tag: Tag): string => plain(textIn(tag));
const textIn = (tag: Tag): string => tag.text + tag.children.map(textIn).join(" ");

/** The names of the buttons in `tag`. */
export const buttons = (tag: Tag): string[] => byName(tag, "button").map(nameOf);

/** An import in progress as the session reports it. */
export function importing(vm: Partial<ImportVM> & Pick<ImportVM, "status">, patch: { fileName?: string | null; canAccept?: boolean; saving?: boolean } = {}): LibraryState["importing"] {
  const report: ImportReport | null = vm.report ?? null;
  return {
    fileName: "fileName" in patch ? (patch.fileName ?? null) : "song.gp5",
    canAccept: patch.canAccept ?? vm.status === "done",
    saving: patch.saving ?? false,
    vm: { report, failure: null, message: null, tracks: [], ...vm },
  };
}
