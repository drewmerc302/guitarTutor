/** A saved copy: everything goes into one file and comes back, and a file that is wrong in any way changes nothing. */

import { exportProfile } from "@gt/persistence";
import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { AppStorage } from "../../src/session/storage/types";
import { filesIn, zipOf } from "../../src/session/zip";
import { importFixture, must, sessionRig, textFile, BLUES, type SessionRig } from "./rig";

const TITLES = (r: SessionRig): string[] => r.session.library.getState().rows.map((x) => x.title).sort();

/** A device in use: a song with a bookmark, a saved progression and view, a best tempo and some history. */
async function livedIn(): Promise<{ r: SessionRig; song: string }> {
  const r = await sessionRig();
  const song = await importFixture(r, BLUES);
  must(await r.session.library.commands.openItem(song));
  must(r.session.play.commands.addBookmark("The turnaround", { bar: 9 }));
  must(r.session.explore.commands.saveLens("My view"));
  must(r.session.practice.commands.save());
  must(r.session.practice.commands.logSession(25, "Scales"));
  await r.session.flush();
  return { r, song };
}

async function copyOf(r: SessionRig): Promise<Uint8Array> {
  const made = await r.session.shell.commands.saveCopy();
  must(made);
  const file = r.saved.at(-1);
  expect(file?.name).toMatch(/^guitar-tutor-backup-\d{4}-\d{2}-\d{2}\.gtbackup$/);
  return file?.data as Uint8Array;
}

describe("a saved copy", () => {
  it("puts everything back on an empty device, and the song plays there", async () => {
    const { r, song } = await livedIn();
    const bytes = await copyOf(r);
    const other = await sessionRig();
    const { commands } = other.session.shell;
    expect(await commands.checkCopy(textFile("a.gtbackup", bytes))).toMatchObject({ ok: true, holds: { savedOn: "2026-12-21", songs: 1, bookmarks: 1, saved: 2, sessions: 1, withoutFile: 0, unread: 0 } });
    expect(TITLES(other)).toEqual([]);
    must(await commands.loadCopy(textFile("a.gtbackup", bytes)));
    expect(TITLES(other)).toEqual(TITLES(r));
    expect(other.session.practice.getState().log.todayMinutes).toBe(25);
    expect(other.session.practice.getState().history).toEqual(r.session.practice.getState().history);
    expect(other.session.library.getState().rows.find((x) => x.id === song)?.bookmarks).toMatchObject([{ name: "The turnaround" }]);
    must(await other.session.library.commands.openItem(song));
    expect(other.session.play.getState().status).toBe("ready");
    // It is all in the storage, not only on the page.
    const next = await sessionRig({ storage: other.storage, subjects: other.subjects });
    expect(TITLES(next)).toEqual(TITLES(r));
    expect(next.session.practice.getState().history).toHaveLength(1);
  });

  it("keeps what only this device has, and does not list the same song or saved item twice", async () => {
    const { r } = await livedIn();
    const bytes = await copyOf(r);
    const { r: other, song: mine } = await livedIn();
    await importFixture(other, "drop-d-capo2");
    const before = TITLES(other);
    // The rigs number their items alike: here the same song has an id of its own.
    const files = filesIn(bytes) ?? new Map<string, Uint8Array<ArrayBuffer>>();
    const list = new TextDecoder().decode(files.get("copy.json")).replaceAll(`"${mine}"`, '"another-id"');
    const renumbered = zipOf([...files].map(([name, data]) => ({ name, bytes: name === "copy.json" ? new TextEncoder().encode(list) : data })));
    must(await other.session.shell.commands.loadCopy(textFile("a.gtbackup", renumbered)));
    expect(TITLES(other)).toEqual(before);
    const songs = other.session.library.getState().rows.filter((x) => x.kind === "song");
    expect(songs.map((x) => x.id)).toContain("another-id");
    expect(songs.find((x) => x.id === "another-id")?.bookmarks).toHaveLength(1);
  });

  it("changes nothing for a file that is cut short, changed, or another's", async () => {
    const { r } = await livedIn();
    const bytes = await copyOf(r);
    const other = await sessionRig();
    const changed = Uint8Array.from(bytes);
    const middle = Math.floor(changed.length / 2);
    changed[middle] = (changed[middle] ?? 0) ^ 1;
    const wrong = {
      "cut short": bytes.slice(0, bytes.length - 40),
      "a byte changed": changed,
      "another zip": zipOf([{ name: "score.gpif", bytes: new Uint8Array(8) }]),
      "the list alone": zipOf([{ name: "copy.json", bytes: new TextEncoder().encode('{"app":"guitar-tutor","version":1}') }]),
      empty: new Uint8Array(),
    };
    for (const [name, data] of Object.entries(wrong)) {
      expect(await other.session.shell.commands.checkCopy(textFile(name, data)), name).toMatchObject({ ok: false });
      expect(await other.session.shell.commands.loadCopy(textFile(name, data)), name).toMatchObject({ ok: false });
    }
    const newer = zipOf([{ name: "copy.json", bytes: new TextEncoder().encode('{"app":"guitar-tutor","version":2}') }]);
    expect(await other.session.shell.commands.checkCopy(textFile("newer", newer))).toMatchObject({ reason: "unknown-version" });
    expect(TITLES(other)).toEqual([]);
    expect(other.session.practice.getState().log.todayMinutes).toBe(0);
  });

  it("changes nothing when there is no room for the songs", async () => {
    const { r } = await livedIn();
    await importFixture(r, "drop-d-capo2");
    const bytes = await copyOf(r);
    const memory = createMemoryStorage();
    let puts = 0;
    const small: AppStorage = {
      ...memory,
      putItem: (item, file, piece) => (file !== undefined && ++puts > 1 ? Promise.reject(new DOMException("full", "QuotaExceededError")) : memory.putItem(item, file, piece)),
    };
    const other = await sessionRig({ storage: small });
    expect(await other.session.shell.commands.loadCopy(textFile("a.gtbackup", bytes))).toMatchObject({ ok: false, reason: "no-room" });
    expect(TITLES(other)).toEqual([]);
    expect(await memory.loadItems()).toEqual([]);
    expect(other.session.practice.getState().log.todayMinutes).toBe(0);
  });

  it("still loads a copy from before there were songs in one", async () => {
    const { r } = await livedIn();
    const old = exportProfile((await r.storage.loadProfile()) as Parameters<typeof exportProfile>[0]);
    const { r: other } = await livedIn();
    const { commands } = other.session.shell;
    must(other.session.practice.commands.logSession(10, "Chords"));
    expect(await commands.checkCopy(textFile("old.json", old))).toEqual({ ok: true, holds: null });
    const songs = TITLES(other);
    must(await commands.loadCopy(textFile("old.json", old)));
    expect(TITLES(other)).toEqual(songs);
    expect(other.session.practice.getState().log.todayMinutes).toBe(25);
  });
});
