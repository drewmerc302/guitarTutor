/**
 * A session for screen tests: chosen state in, commands out. Nothing sounds
 * and no command does anything but be written down. It uses nothing of Node, so
 * a browser test can load it from the dev server and render a screen with it.
 */

import type { ScreenSession } from "../../src/session";
import type { SessionDeps } from "../../src/session/deps";
import { createSession } from "../../src/session/session";
import { createMemoryStorage } from "../../src/session/storage/memory";

export type ScreenName = keyof ScreenSession;
type StateOf<S extends ScreenName> = ReturnType<ScreenSession[S]["getState"]>;
type CommandsOf<S extends ScreenName> = ScreenSession[S]["commands"];

export interface FakeOptions {
  /** State to show, field by field, on top of that of `from`. */
  state?: { [S in ScreenName]?: Partial<StateOf<S>> };
  /** What commands answer; by default all goes well. */
  results?: { [S in ScreenName]?: Partial<CommandsOf<S>> };
  /** The session whose state is the starting point, for example one with a song open; a new and empty one when left out. */
  from?: ScreenSession;
}

export interface FakeCall {
  screen: ScreenName;
  command: string;
  args: readonly unknown[];
}

export interface FakeSession {
  /** Give this to `SessionProvider`. */
  session: ScreenSession;
  /** Every command so far, in order. */
  calls: FakeCall[];
  /** Changes state fields and tells the readers. */
  set<S extends ScreenName>(screen: S, patch: Partial<StateOf<S>>): void;
}

const unused = (): never => {
  throw new Error("a fake session has no sound");
};

/** 21 December 2026, 10:00 UTC. */
const NOW = Date.UTC(2026, 11, 21, 10);

/** What a new session needs to say what it shows, and no more. */
export const stillDeps = (): SessionDeps => ({
  clock: { epochMs: () => NOW, utcOffsetMinutes: () => 0, perfNow: () => 0 },
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  openStorage: () => Promise.resolve(createMemoryStorage()),
  unsaved: { get: () => null, set: () => undefined },
  audio: unused,
  readerHosts: () => ({ score: { importFile: unused, prepare: unused, cancel: () => undefined, dispose: () => undefined }, pdf: { read: unused, cancel: () => undefined } }),
  keepAwake: () => undefined,
  copyText: () => Promise.resolve(),
  saveFile: () => undefined,
  openFile: () => undefined,
  linkTo: (screen, code) => `http://localhost/#/${screen}/${code}`,
  navigate: () => undefined,
  newId: () => "id",
});

type AsyncKeys<C> = { [K in keyof C]: C[K] extends (...args: never[]) => Promise<unknown> ? K : never }[keyof C];
/** The commands that answer with a promise. */
const ASYNC: { [S in ScreenName]: Record<AsyncKeys<CommandsOf<S>>, true> } = {
  play: { openItem: true, openAt: true, chooseTrack: true },
  explore: { copyLink: true },
  practice: { copyLink: true },
  library: { openItem: true, deleteItem: true, deleteItems: true, findSame: true, fingerprints: true, restoreItem: true, forgetDeleted: true, bringBackDemo: true, renameItem: true, renameItems: true, exportItem: true, importFile: true, acceptImport: true },
  shell: { saveCopy: true, checkCopy: true, loadCopy: true, undoToast: true },
  tuner: { listen: true },
  jam: { start: true },
  licks: { start: true },
  technique: { start: true, listen: true },
};

export async function fakeSession({ state = {}, results = {}, from }: FakeOptions = {}): Promise<FakeSession> {
  let base = from;
  if (base === undefined) {
    const fresh = createSession(stillDeps());
    await fresh.ready;
    base = fresh;
  }
  const calls: FakeCall[] = [];
  const setters = new Map<ScreenName, (patch: object) => void>();

  function fake<S extends ScreenName>(screen: S, real: ScreenSession[S]): ScreenSession[S] {
    let current: object = { ...real.getState(), ...state[screen] };
    const listeners = new Set<() => void>();
    setters.set(screen, (patch) => {
      current = { ...current, ...patch };
      for (const listener of [...listeners]) listener();
    });
    const answers = (results[screen] ?? {}) as Record<string, ((...args: unknown[]) => unknown) | undefined>;
    const commands = Object.fromEntries(
      Object.keys(real.commands).map((command) => [
        command,
        (...args: unknown[]): unknown => {
          calls.push({ screen, command, args });
          // The two sheets are the session's: opening and closing them are the commands that change its state.
          if (screen === "shell" && (command === "openSettings" || command === "closeSettings")) setters.get("shell")?.({ settingsOpen: command === "openSettings" });
          if (screen === "shell" && (command === "openBackup" || command === "closeBackup")) setters.get("shell")?.({ backupOpen: command === "openBackup" });
          const answer = answers[command];
          if (answer !== undefined) return answer(...args);
          if (command === "pressKey") return true;
          // Nothing in a fake Library is a copy of anything, and there is always room.
          if (command === "findSame") return Promise.resolve(null);
          if (command === "fingerprints") return Promise.resolve(new Set<string>());
          if (command === "hasRoom") return true;
          // A copy from before there were songs in one.
          if (command === "checkCopy") return Promise.resolve({ ok: true, holds: null });
          return command in ASYNC[screen] ? Promise.resolve({ ok: true }) : { ok: true };
        },
      ]),
    );
    return {
      ...real,
      getState: () => current,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      commands,
    } as unknown as ScreenSession[S];
  }

  return {
    session: {
      play: fake("play", base.play),
      explore: fake("explore", base.explore),
      practice: fake("practice", base.practice),
      library: fake("library", base.library),
      shell: fake("shell", base.shell),
      tuner: fake("tuner", base.tuner),
      jam: fake("jam", base.jam),
      licks: fake("licks", base.licks),
      technique: fake("technique", base.technique),
    },
    calls,
    set: (screen, patch) => setters.get(screen)?.(patch),
  };
}
