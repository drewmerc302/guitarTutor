import { beforeAll, describe, expect, it, vi } from "vitest";
import type { ImportHost, PrepareOutcome } from "../../src/session/host/importHost";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { FileLike, Outcome } from "../../src/session/types";
import { FOUR_TRACKS } from "../play/support/pieces";
import { inProcessImportHost, must, sessionRig, textFile, type SessionRig } from "./rig";

type At = "idle" | "reading" | "ready" | "preparing" | "storing" | "failed";
type Command = "importFile" | "chooseTrack" | "acceptImport" | "cancelImport";

const file = (name: string): FileLike => textFile(name, FOUR_TRACKS.text);

/** The import as a screen sees it, in a few words. */
function shows(r: SessionRig): string {
  const { fileName, vm, canAccept, saving } = r.session.library.getState().importing;
  const track = vm.tracks.findIndex((t) => t.selected);
  return [fileName ?? "no file", vm.status, ...(track < 0 ? [] : [`track ${String(track)}`]), ...(canAccept ? ["can accept"] : []), ...(saving ? ["saving"] : [])].join(", ");
}

/** What holds a step back until `open`; what was held is dropped by `end`, as a canceled worker drops it. */
function gate() {
  let shut = true;
  const held: { go(): void; end(): void }[] = [];
  return {
    pass: <T>(run: () => Promise<T>, ended: T): Promise<T> =>
      shut ? new Promise<T>((resolve) => held.push({ go: () => resolve(run()), end: () => resolve(ended) })) : run(),
    open(): void {
      shut = false;
      for (const h of held.splice(0)) h.go();
    },
    end(): void {
      for (const h of held.splice(0)) h.end();
    },
    count: (): number => held.length,
  };
}

const CANCELLED: PrepareOutcome = { ok: false, reason: "cancelled", detail: "cancelled", ms: 0 };

/** A session whose import has come to `at` and waits there, with the command that brought it there still running where one is. */
async function reach(at: At) {
  const reading = gate();
  const preparing = gate();
  const storing = gate();
  if (at !== "preparing") preparing.open();
  if (at !== "storing") storing.open();
  const storage = createMemoryStorage();
  const put = storage.putItem.bind(storage);
  storage.putItem = (...args) => storing.pass(() => put(...args), undefined);
  const importHost = (): ImportHost => {
    const host = inProcessImportHost();
    return {
      ...host,
      prepare: (trackId) => preparing.pass(() => host.prepare(trackId), CANCELLED),
      cancel() {
        preparing.end();
        host.cancel();
      },
    };
  };
  const r = await sessionRig({ storage, importHost });
  const library = r.session.library.commands;
  let running: Promise<Outcome> | undefined;
  if (at === "reading") {
    const first = file("first.atex");
    running = library.importFile({ ...first, arrayBuffer: () => reading.pass(() => first.arrayBuffer(), new ArrayBuffer(0)) });
  } else if (at === "failed") {
    await library.importFile(textFile("first.atex", "this is not a score"));
  } else if (at !== "idle") {
    must(await library.importFile(file("first.atex")));
    if (at !== "ready") {
      running = library.acceptImport();
      const held = at === "preparing" ? preparing : storing;
      await vi.waitFor(() => expect(held.count()).toBe(1));
    }
  }
  const release = (): void => {
    reading.open();
    preparing.open();
    storing.open();
  };
  return { r, library, running, release };
}

interface Cell {
  at: At;
  command: Command;
  /** The import right after the command. */
  now: string;
  /** What the command answers: "ok" or the reason of the refusal; left out for a command that answers nothing. */
  answer?: string;
  /** What the command that was still running answers. */
  earlier?: string;
  /** The import and the number of items once all is done. */
  then: string;
  total: number;
}

const NONE = "no file, idle";
const FIRST_READY = "first.atex, done, track 0, can accept";
const FIRST_SAVING = "first.atex, done, track 0, saving";
const FIRST_READING = "first.atex, reading";
const FAILED = "first.atex, failed";
const NEXT_READING = "next.atex, reading";
const NEXT_READY = "next.atex, done, track 0, can accept";

const CELLS: readonly Cell[] = [
  { at: "idle", command: "importFile", now: NEXT_READING, answer: "ok", then: NEXT_READY, total: 0 },
  { at: "idle", command: "chooseTrack", now: NONE, then: NONE, total: 0 },
  { at: "idle", command: "acceptImport", now: NONE, answer: "nothing-to-add", then: NONE, total: 0 },
  { at: "idle", command: "cancelImport", now: NONE, then: NONE, total: 0 },

  { at: "reading", command: "importFile", now: NEXT_READING, answer: "ok", earlier: "replaced", then: NEXT_READY, total: 0 },
  { at: "reading", command: "chooseTrack", now: FIRST_READING, earlier: "ok", then: FIRST_READY, total: 0 },
  { at: "reading", command: "acceptImport", now: FIRST_READING, answer: "nothing-to-add", earlier: "ok", then: FIRST_READY, total: 0 },
  { at: "reading", command: "cancelImport", now: NONE, earlier: "replaced", then: NONE, total: 0 },

  { at: "ready", command: "importFile", now: NEXT_READING, answer: "ok", then: NEXT_READY, total: 0 },
  { at: "ready", command: "chooseTrack", now: "first.atex, done, track 1, can accept", then: "first.atex, done, track 1, can accept", total: 0 },
  { at: "ready", command: "acceptImport", now: FIRST_SAVING, answer: "ok", then: NONE, total: 1 },
  { at: "ready", command: "cancelImport", now: NONE, then: NONE, total: 0 },

  { at: "preparing", command: "importFile", now: NEXT_READING, answer: "ok", earlier: "replaced", then: NEXT_READY, total: 0 },
  // The track that is being added is the one shown: a choice made now would not be in what is saved.
  { at: "preparing", command: "chooseTrack", now: FIRST_SAVING, earlier: "ok", then: NONE, total: 1 },
  { at: "preparing", command: "acceptImport", now: FIRST_SAVING, answer: "nothing-to-add", earlier: "ok", then: NONE, total: 1 },
  { at: "preparing", command: "cancelImport", now: NONE, earlier: "replaced", then: NONE, total: 0 },

  { at: "storing", command: "importFile", now: NEXT_READING, answer: "ok", earlier: "ok", then: NEXT_READY, total: 1 },
  { at: "storing", command: "chooseTrack", now: FIRST_SAVING, earlier: "ok", then: NONE, total: 1 },
  { at: "storing", command: "acceptImport", now: FIRST_SAVING, answer: "nothing-to-add", earlier: "ok", then: NONE, total: 1 },
  { at: "storing", command: "cancelImport", now: NONE, earlier: "replaced", then: NONE, total: 0 },

  { at: "failed", command: "importFile", now: NEXT_READING, answer: "ok", then: NEXT_READY, total: 0 },
  { at: "failed", command: "chooseTrack", now: FAILED, then: FAILED, total: 0 },
  { at: "failed", command: "acceptImport", now: FAILED, answer: "nothing-to-add", then: FAILED, total: 0 },
  { at: "failed", command: "cancelImport", now: NONE, then: NONE, total: 0 },
];

const said = (outcome: Outcome | undefined): string | undefined => (outcome === undefined ? undefined : outcome.ok ? "ok" : outcome.reason);

/** Every state of an import against every command of it. */
describe("library: the import", () => {
  /** The id of the second track of the file. */
  let second = "";
  beforeAll(async () => {
    const r = await sessionRig();
    must(await r.session.library.commands.importFile(file("first.atex")));
    second = r.session.library.getState().importing.vm.tracks[1]?.id ?? "";
  });

  it.each(CELLS)("$at: $command", async ({ at, command, now, answer, earlier, then, total }) => {
    const { r, library, running, release } = await reach(at);
    let asked: Promise<Outcome> | undefined;
    if (command === "importFile") asked = library.importFile(file("next.atex"));
    else if (command === "chooseTrack") library.chooseTrack(second);
    else if (command === "acceptImport") asked = library.acceptImport();
    else library.cancelImport();
    expect(shows(r)).toBe(now);
    release();
    expect(said(await asked)).toBe(answer);
    expect(said(await running)).toBe(earlier);
    expect(shows(r)).toBe(then);
    expect(r.session.library.getState().total).toBe(total);
    expect(await r.storage.loadItems()).toHaveLength(total);
  });
});
