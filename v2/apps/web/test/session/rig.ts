/**
 * A session on fakes: the transport tests' mocked world and recording sink,
 * memory storage, and an import host that runs the real importer in process.
 */

import { readFileSync } from "node:fs";
import type { AudioEvent, Score } from "@gt/contracts";
import { importScore } from "@gt/importers";
import type { PdfHost } from "../../src/import/pdfHost";
import type { ImportHost } from "../../src/session/host/importHost";
import type { SessionDeps } from "../../src/session/deps";
import { preparePiece } from "../../src/session/piece";
import { createSession } from "../../src/session/session";
import { createMemoryStorage } from "../../src/session/storage/memory";
import type { AppStorage } from "../../src/session/storage/types";
import type { FileLike, Outcome, Screen, Session } from "../../src/session/types";
import { FakeWorld, RecordingSink } from "../transport/harness";

export const BLUES = "blues-12bar-bm";

/** 21 December 2026, 10:00 UTC, at the start of every rig. */
export const START_EPOCH = Date.UTC(2026, 11, 21, 10);
export const DAY_MS = 86_400_000;

/** A fixture as the browser would hand it over. */
export function fixtureFile(name: string, fileName = `${name}.atex`): FileLike {
  const bytes = new Uint8Array(readFileSync(new URL(`../../../../fixtures/${name}/source.atex`, import.meta.url)));
  return textFile(fileName, bytes);
}

export function textFile(name: string, content: string | Uint8Array): FileLike {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  return { name, size: bytes.length, arrayBuffer: () => Promise.resolve(new Uint8Array(bytes).buffer) };
}

/** The import host without a worker. The bytes it is given are detached, as a transfer to a worker detaches them. */
export function inProcessImportHost(): ImportHost {
  let score: Score | undefined;
  return {
    importFile(sent, filename) {
      const bytes = structuredClone(sent, { transfer: [sent.buffer as ArrayBuffer] });
      const r = importScore(bytes, { filename });
      score = r.ok ? r.value.score : undefined;
      return Promise.resolve(
        r.ok
          ? {
              ok: true as const,
              report: r.value.report,
              title: r.value.score.title,
              ...(r.value.score.artist === undefined ? {} : { artist: r.value.score.artist }),
              ms: 1,
            }
          : { ok: false as const, reason: r.reason, detail: r.reason, ms: 1 },
      );
    },
    prepare(trackId) {
      if (score === undefined) return Promise.resolve({ ok: false, reason: "reload-needed", detail: "gone", ms: 0 });
      const r = preparePiece(score, trackId);
      return Promise.resolve(r.ok ? { ok: true, prepared: r.value, ms: 1 } : { ok: false, reason: "prepare-failed", detail: r.reason, ms: 1 });
    },
    cancel() {
      score = undefined;
    },
    dispose() {
      score = undefined;
    },
  };
}

export interface SessionRig {
  world: FakeWorld;
  sink: RecordingSink;
  storage: AppStorage;
  session: Session;
  copied: string[];
  saved: { name: string; mime: string; data: string | Uint8Array }[];
  /** The files that were opened to be read. */
  opened: { name: string; mime: string; data: Uint8Array }[];
  /** What the wake lock was asked, in order. */
  awake: boolean[];
  /** Milliseconds added to the calendar. */
  calendar: { shift: number };
  /** The note of where the player was, as the page keeps it. */
  place: { text: string | null; refuses?: boolean };
  /** The subject of each screen, as the page keeps it; give it to the next rig to start another visit. */
  subjects: Map<string, string>;
  /** The audio context's own state, as the browser would report it; it starts running. */
  sound: { running: boolean; set(running: boolean): void; resumes: number };
  /** Every event handed to the sink. */
  events(): AudioEvent[];
}

export interface RigOptions {
  storage?: AppStorage;
  openStorage?: () => Promise<AppStorage>;
  copyText?: (text: string) => Promise<void>;
  /** What the last page left unsaved, and leaves now. */
  unsaved?: { text: string | null };
  /** The note of where the player was: what the last visit left, and what this one leaves. With `refuses` the browser's storage throws. */
  place?: { text: string | null; refuses?: boolean };
  /** What each screen keeps of its own subject on the device: what the last visit left, and what this one leaves. */
  subjects?: Map<string, string>;
  /** The demo piece ships with the app: on for a rig that is meant to have it. A deleted one is kept in `subjects` as the page keeps it. */
  demo?: boolean;
  /** The chord sheets that ship with it. */
  demoSheets?: boolean;
  /** The other tabs that have the app open. */
  tabs?: SessionDeps["tabs"];
  /** What its new ids start with; two rigs that share a storage need different ones. */
  ids?: string;
  /** What reads a PDF (the real reader needs a browser): given, a PDF is read by it. */
  readPdf?: PdfHost["read"];
  /** Called when a PDF read is canceled. */
  cancelPdf?: () => void;
  /** The band of the Jam page; left out, there is none. */
  band?: SessionDeps["band"];
  /** The microphone; left out, there is none. */
  microphone?: SessionDeps["microphone"];
  /** Makes an import host, in place of the one that answers at once; for tests where reads overlap. */
  importHost?: () => ImportHost;
}

/** A session that has read its storage, showing the Library. */
export async function sessionRig(options: RigOptions = {}): Promise<SessionRig> {
  const rig = pendingRig(options);
  await rig.session.ready;
  return rig;
}

/** The same before the storage has been read. */
export function pendingRig(options: RigOptions = {}): SessionRig {
  const world = new FakeWorld();
  const sink = new RecordingSink(world.now);
  const storage = options.storage ?? createMemoryStorage();
  const copied: string[] = [];
  const saved: SessionRig["saved"] = [];
  const opened: SessionRig["opened"] = [];
  const awake: boolean[] = [];
  const calendar = { shift: 0 };
  const unsaved = options.unsaved ?? { text: null };
  const place = options.place ?? { text: null };
  const subjects = options.subjects ?? new Map<string, string>();
  let ids = 0;
  const start = world.perf;
  const sound: SessionRig["sound"] = {
    running: true,
    resumes: 0,
    set(running) {
      sound.running = running;
      for (const l of [...soundListeners]) l();
    },
  };
  const soundListeners = new Set<() => void>();
  const audio = {
    runtime: world.deps(sink),
    resume: () => {
      sound.resumes++;
      return undefined;
    },
  };
  const deps: SessionDeps = {
    clock: {
      epochMs: () => START_EPOCH + calendar.shift + (world.perf - start),
      utcOffsetMinutes: () => 0,
      perfNow: () => world.perf,
    },
    setTimeout(fn, ms) {
      const handle = world.setInterval(() => {
        world.clearInterval(handle);
        fn();
      }, ms);
      return handle;
    },
    clearTimeout: (handle) => world.clearInterval(handle),
    openStorage: options.openStorage ?? ((): Promise<AppStorage> => Promise.resolve(storage)),
    unsaved: { get: () => unsaved.text, set: (text) => void (unsaved.text = text) },
    place: {
      get() {
        if (place.refuses === true) throw new Error("storage is refused");
        return place.text;
      },
      set(text) {
        if (place.refuses === true) throw new Error("storage is refused");
        place.text = text;
      },
    },
    subject: {
      get: (name) => subjects.get(name) ?? null,
      set(name, text) {
        if (text === null) subjects.delete(name);
        else subjects.set(name, text);
      },
    },
    ...(options.tabs === undefined ? {} : { tabs: options.tabs }),
    ...(options.demo === true ? { demo: { fileName: "amazing-grace.atex", text: readFileSync(new URL("../../src/assets/amazing-grace.atex", import.meta.url), "utf8") } } : {}),
    ...(options.demoSheets === true
      ? { demoSheets: ["house-of-the-rising-sun.cho"].map((fileName) => ({ fileName, text: readFileSync(new URL(`../../src/assets/${fileName}`, import.meta.url), "utf8") })) }
      : {}),
    audio: () => audio,
    ...(options.band === undefined ? {} : { band: options.band }),
    ...(options.microphone === undefined ? {} : { microphone: options.microphone }),
    soundWatch: {
      running: () => sound.running,
      subscribe(listener) {
        soundListeners.add(listener);
        return () => void soundListeners.delete(listener);
      },
    },
    readerHosts: () => ({
      score: options.importHost?.() ?? inProcessImportHost(),
      pdf: {
        read: options.readPdf ?? ((): ReturnType<PdfHost["read"]> => Promise.resolve({ ok: false, kind: "unreadable", message: "This rig reads no PDF." })),
        cancel: options.cancelPdf ?? ((): void => undefined),
      },
    }),
    keepAwake: (on) => awake.push(on),
    copyText:
      options.copyText ??
      ((text): Promise<void> => {
        copied.push(text);
        return Promise.resolve();
      }),
    saveFile: (name, mime, data) => saved.push({ name, mime, data }),
    openFile: (name, mime, data) => opened.push({ name, mime, data }),
    linkTo: (screen, code) => `http://localhost/#/${screen}/${code}`,
    navigate: (screen: Screen) => session.enterScreen(screen),
    newId: () => `${options.ids ?? "id"}-${String(++ids)}`,
  };
  const session: Session = createSession(deps);
  return { world, sink, storage, session, copied, saved, opened, awake, calendar, place, subjects, sound, events: () => sink.handedOver().map((h) => h.event) };
}

/** The id of a fixture imported into the library. */
export async function importFixture(r: SessionRig, name: string): Promise<string> {
  const { commands } = r.session.library;
  must(await commands.importFile(fixtureFile(name)));
  const accepted = await commands.acceptImport();
  must(accepted);
  if (accepted.id === undefined) throw new Error("the import has no id");
  return accepted.id;
}

/** Fails the test with the message of a refused command. */
export function must(outcome: Outcome): void {
  if (!outcome.ok) throw new Error(`refused: ${outcome.reason}: ${outcome.message}`);
}
