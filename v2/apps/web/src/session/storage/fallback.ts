import { createMemoryStorage } from "./memory";
import { itemIdOf, type AppStorage, type StoredItem, type StoredPiece } from "./types";

const NO_STORAGE = "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page.";
const NO_ROOM = "There is no room left to save. What you add from now on is gone when you close the page. Deleting something in the Library makes room.";

/** Longest wait for the browser's storage to open, ms. */
const OPEN_TIMEOUT_MS = 5000;

export interface FallbackDeps {
  open(): Promise<AppStorage>;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Told, in plain words, when something can only be kept for this visit; `null` when that is over. */
  onNotice(text: string | null): void;
}

/** The profile's place among the item ids. */
const PROFILE = Symbol("profile");
type Key = string | typeof PROFILE;
/** What is owed for an item whose deletion was refused. */
const DELETED = Symbol("deleted");

const isQuota = (error: unknown): boolean => error instanceof DOMException && error.name === "QuotaExceededError";

/**
 * Storage that never fails: what the browser does not take is kept in memory
 * for the visit, and the player is told. The browser's storage is tried again
 * for every later write, since room can be made: once it takes one, what was
 * kept is written too.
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

  /** What the storage has yet to take: items and the profile, which only memory has, and deletions. */
  const owed = new Map<Key, unknown>();
  /** The notice of a failure that nothing tries again: it stays for the visit. */
  let lasting: string | null = null;
  /** The last write or delete asked for of each, and whether it is over. */
  const latest = new Map<Key, { over: boolean }>();
  const asking = (key: Key, task: () => Promise<void>): Promise<void> => {
    const asked = { over: false };
    latest.set(key, asked);
    return task().finally(() => {
      asked.over = true;
    });
  };

  /**
   * Does what is owed, one after another. What is being written or deleted just now is left to whoever asked,
   * so that nothing deleted comes back and no older copy lands on a newer one.
   */
  const pass = async (storage: AppStorage): Promise<void> => {
    for (const [key, value] of [...owed]) {
      if (closed) return;
      const asked = latest.get(key);
      if (asked?.over !== true) continue;
      let put: () => Promise<void>;
      if (key === PROFILE) put = () => storage.putProfile(value);
      else if (value === DELETED) put = () => storage.deleteItem(key);
      else {
        const file = (await memory.loadFile(key)) as Uint8Array<ArrayBuffer> | undefined;
        const piece = (await memory.loadPiece(key)) as StoredPiece | undefined;
        put = () => storage.putItem(value as StoredItem, file, piece);
      }
      // Nothing may be awaited between this and the write: a deletion asked for later must reach the storage after it.
      if (latest.get(key) !== asked) continue;
      try {
        await put();
      } catch (error) {
        deps.onNotice(isQuota(error) ? NO_ROOM : NO_STORAGE);
        continue;
      }
      if (latest.get(key) !== asked) continue;
      owed.delete(key);
      await (key === PROFILE ? memory.putProfile(undefined) : memory.deleteItem(key));
    }
    if (owed.size > 0) return;
    full = false;
    deps.onNotice(lasting);
  };
  let passes = Promise.resolve();
  let passWaiting = false;
  /** A pass after a write the storage took; writes taken while one waits to start share it. Its own writes ask for none. */
  const catchUp = (storage: AppStorage): void => {
    if (passWaiting) return;
    passWaiting = true;
    passes = passes.then(() => {
      passWaiting = false;
      return pass(storage);
    });
  };

  /** Writes to the browser's storage; what it refuses goes to `keep`. */
  const write = async (put: (storage: AppStorage) => Promise<void>, keep: () => Promise<void>, ofItem = false): Promise<void> => {
    const storage = await real;
    if (storage === undefined) return keep();
    try {
      await put(storage);
      if (ofItem) full = false;
      catchUp(storage);
    } catch (error) {
      const quota = isQuota(error);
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
        lasting = NO_STORAGE;
        deps.onNotice(lasting);
        return [];
      }
    },
    loadProfile: () => read((s) => s.loadProfile()),
    loadFile: (id) => read((s) => s.loadFile(id)),
    loadPiece: (id) => read((s) => s.loadPiece(id)),
    putItem(item, file, piece) {
      const id = itemIdOf(item);
      return asking(id, () =>
        write(
          async (s) => {
            // An item kept in memory brings its file and piece along once there is room for it.
            const keptFile = file ?? ((await memory.loadFile(id)) as typeof file);
            const keptPiece = piece ?? ((await memory.loadPiece(id)) as typeof piece);
            await s.putItem(item, keptFile, keptPiece);
            owed.delete(id);
            await memory.deleteItem(id);
          },
          () => {
            owed.set(id, item);
            return memory.putItem(item, file, piece);
          },
          true,
        ),
      );
    },
    deleteItem: (id) =>
      asking(id, async () => {
        owed.delete(id);
        await memory.deleteItem(id);
        // Cleared once more when the storage has answered: a write under way at the time may have been refused and kept since.
        await write(
          async (s) => {
            await s.deleteItem(id);
            owed.delete(id);
            await memory.deleteItem(id);
          },
          () => {
            owed.set(id, DELETED);
            return memory.deleteItem(id);
          },
        );
      }),
    putProfile: (doc) =>
      asking(PROFILE, () =>
        write(
          async (s) => {
            await s.putProfile(doc);
            owed.delete(PROFILE);
            await memory.putProfile(undefined);
          },
          () => {
            owed.set(PROFILE, doc);
            return memory.putProfile(doc);
          },
        ),
      ),
    keepRejectedProfile: (doc) =>
      write(
        async (s) => {
          try {
            await s.keepRejectedProfile(doc);
          } catch (error) {
            lasting = isQuota(error) ? NO_ROOM : NO_STORAGE;
            throw error;
          }
        },
        () => Promise.resolve(),
      ),
    close() {
      closed = true;
      void real.then((s) => s?.close());
    },
  };
}
