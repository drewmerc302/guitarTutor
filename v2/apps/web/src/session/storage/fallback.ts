import { createMemoryStorage } from "./memory";
import { itemIdOf, type AppStorage } from "./types";

const NO_STORAGE = "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page.";
const NO_ROOM = "There is no room left to save. What you add from now on is gone when you close the page. Deleting something in the Library makes room.";

/** Longest wait for the browser's storage to open, ms. */
const OPEN_TIMEOUT_MS = 5000;

export interface FallbackDeps {
  open(): Promise<AppStorage>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Told, in plain words, when something can only be kept for this visit. */
  onNotice(text: string): void;
}

/**
 * Storage that never fails: what the browser does not take is kept in memory
 * for the visit, and the player is told. The browser's storage is tried again
 * for every later write, since room can be made.
 */
export function createFallbackStorage(deps: FallbackDeps): AppStorage {
  const memory = createMemoryStorage();
  let closed = false;
  /** The last write was refused for lack of room. */
  let full = false;

  const real: Promise<AppStorage | undefined> = new Promise((resolve) => {
    const giveUp = (): void => {
      deps.onNotice(NO_STORAGE);
      resolve(undefined);
    };
    const timer = deps.setTimeout(giveUp, OPEN_TIMEOUT_MS);
    // `open` may throw as well as reject.
    void Promise.resolve()
      .then(() => deps.open())
      .then(
        (storage) => {
          deps.clearTimeout(timer);
          if (closed) storage.close();
          resolve(storage);
        },
        () => {
          deps.clearTimeout(timer);
          giveUp();
        },
      );
  });

  /** Writes to the browser's storage; what it refuses goes to `keep`. */
  const write = async (put: (storage: AppStorage) => Promise<void>, keep: () => Promise<void>, ofItem = false): Promise<void> => {
    const storage = await real;
    if (storage === undefined) return keep();
    try {
      await put(storage);
      if (ofItem) full = false;
    } catch (error) {
      const quota = error instanceof DOMException && error.name === "QuotaExceededError";
      if (ofItem) full = quota;
      deps.onNotice(quota ? NO_ROOM : NO_STORAGE);
      await keep();
    }
  };
  /** What this visit kept in memory, else what the browser has. */
  const read = async (load: (storage: AppStorage) => Promise<unknown>): Promise<unknown> => {
    const kept = await load(memory);
    if (kept !== undefined) return kept;
    try {
      return await load((await real) ?? memory);
    } catch {
      return undefined;
    }
  };

  return {
    noRoom: () => full,
    async loadItems() {
      const storage = await real;
      try {
        return (await storage?.loadItems()) ?? [];
      } catch {
        deps.onNotice(NO_STORAGE);
        return [];
      }
    },
    loadProfile: () => read((s) => s.loadProfile()),
    loadFile: (id) => read((s) => s.loadFile(id)),
    loadPiece: (id) => read((s) => s.loadPiece(id)),
    putItem: (item, file, piece) =>
      write(
        async (s) => {
          // An item kept in memory brings its file and piece along once there is room for it.
          const id = itemIdOf(item);
          const keptFile = file ?? ((await memory.loadFile(id)) as typeof file);
          const keptPiece = piece ?? ((await memory.loadPiece(id)) as typeof piece);
          await s.putItem(item, keptFile, keptPiece);
          await memory.deleteItem(id);
        },
        () => memory.putItem(item, file, piece),
        true,
      ),
    async deleteItem(id) {
      await memory.deleteItem(id);
      await write(
        (s) => s.deleteItem(id),
        () => Promise.resolve(),
      );
    },
    putProfile: (doc) =>
      write(
        (s) => s.putProfile(doc),
        () => memory.putProfile(doc),
      ),
    keepRejectedProfile: (doc) =>
      write(
        (s) => s.keepRejectedProfile(doc),
        () => Promise.resolve(),
      ),
    close() {
      closed = true;
      void real.then((s) => s?.close());
    },
  };
}
