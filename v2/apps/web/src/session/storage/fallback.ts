import { createMemoryStorage } from "./memory";
import { itemIdOf, type AppStorage, type GoneItem, type StoredItem } from "./types";

const NO_STORAGE = "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page.";
const NO_ROOM = "There is no room left to save. What you add from now on is gone when you close the page. To make room, delete some songs, then delete them for good under Recently deleted, at the end of your songs.";

const NOT_ASIDE =
  "Your saved settings and practice log could not be read, and they could not be put aside. They are left as they were, so what you change in your settings and practice log is gone when you close the page.";
const NOT_ASIDE_NO_ROOM = `${NOT_ASIDE} Deleting a song for good, under Recently deleted at the end of your songs, makes room.`;
const NOT_LOADED =
  "Your saved settings and practice log could not be read this time. They are left as they were, so what you change in your settings and practice log is gone when you close the page. Opening Guitar Tutor again may bring them back.";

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
 * kept is written too. The stored profile is held, and the new one stays in
 * memory, while writing over it could lose it: until one that cannot be read has
 * been put aside, and for the whole visit when it could not be loaded.
 */
export function createFallbackStorage(deps: FallbackDeps): AppStorage {
  const memory = createMemoryStorage();
  let closed = false;
  /** The last write was refused for lack of room. */
  let full = false;

  /** The notice last given. */
  let told: string | null = null;
  const tell = (text: string | null): void => {
    told = text;
    deps.onNotice(text);
  };

  /** The storage never opened. */
  let unopened = false;
  const real: Promise<AppStorage | undefined> = new Promise((resolve) => {
    const giveUp = (): void => {
      unopened = true;
      tell(NO_STORAGE);
      resolve(undefined);
    };
    const timer = deps.setTimeout(giveUp, OPEN_TIMEOUT_MS);
    // `open` may throw as well as reject.
    void Promise.resolve()
      .then(() => deps.open())
      .then(async (storage) => {
        // Open is not enough: a database can open and then answer nothing.
        try {
          await storage.loadProfile();
        } catch {
          // It answered. `loadProfile` below says what a failure means.
        }
        return storage;
      })
      .then(
        (storage) => {
          deps.clearTimeout(timer);
          // Too late counts as closed: the visit is kept in memory by then.
          if (closed || unopened) storage.close();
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
  const asking = (key: Key, task: (newest: () => boolean) => Promise<void>): Promise<void> => {
    const asked = { over: false };
    latest.set(key, asked);
    return task(() => latest.get(key) === asked).finally(() => {
      asked.over = true;
    });
  };

  /**
   * Set while the stored profile must not be written over. `notice` is what to say about it, and stands over the other
   * lasting notices. `aside` puts it aside; without it, the profile stays held for the visit.
   */
  let held: { notice?: string; aside?: () => Promise<void> } | undefined;
  /** The try under way, shared by all who wait for it, so that they go on in the order they came. */
  let attempt: Promise<void> | undefined;
  /** Resolves once the stored profile may be written over; rejects while it is held. */
  const release = (): Promise<void> => {
    const holding = held;
    if (holding === undefined) return Promise.resolve();
    if (holding.aside === undefined) return Promise.reject(new Error("the stored profile was not loaded"));
    attempt ??= holding
      .aside()
      .then(
        () => {
          held = undefined;
          if (told === holding.notice) tell(lasting);
        },
        (error: unknown) => {
          holding.notice = isQuota(error) ? NOT_ASIDE_NO_ROOM : NOT_ASIDE;
          throw error;
        },
      )
      .finally(() => {
        attempt = undefined;
      });
    return attempt;
  };

  /**
   * Does what is owed, one after another. What is being written or deleted just now is left to whoever asked,
   * so that nothing deleted comes back and no older copy lands on a newer one.
   */
  const pass = async (storage: AppStorage): Promise<void> => {
    if (held !== undefined && !closed) {
      try {
        await release();
      } catch {
        // The profile stays held; the items do not wait for it.
      }
    }
    for (const key of [...owed.keys()]) {
      if (closed) return;
      if (key === PROFILE && held !== undefined) continue;
      const asked = latest.get(key);
      if (asked?.over !== true || !owed.has(key)) continue;
      // Read now, not when the pass began: a newer one may have been refused since.
      const value = owed.get(key);
      let put: () => Promise<void>;
      if (key === PROFILE) put = () => storage.putProfile(value);
      else if (value === DELETED) put = () => storage.deleteItem(key);
      else {
        const { file, piece } = memory.peek(key);
        put = () => storage.putItem(value as StoredItem | GoneItem, file, piece);
      }
      // Nothing may be awaited between the look at `latest` and the write: a deletion asked for later must reach the storage after it.
      try {
        await put();
      } catch (error) {
        tell(isQuota(error) ? NO_ROOM : NO_STORAGE);
        continue;
      }
      if (latest.get(key) !== asked) continue;
      owed.delete(key);
      await (key === PROFILE ? memory.putProfile(undefined) : memory.deleteItem(key));
    }
    // A held profile is owed, but it has its own notice.
    if (owed.size > (held !== undefined && owed.has(PROFILE) ? 1 : 0)) return;
    full = false;
    tell(held?.notice ?? lasting);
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

  /** Writes to the browser's storage; what it refuses goes to `keep`. `notice` may give other words for the refusal. */
  const write = async (
    put: (storage: AppStorage) => Promise<void>,
    keep: () => Promise<void>,
    ofItem = false,
    notice?: () => string | undefined,
  ): Promise<void> => {
    const storage = await real;
    if (storage === undefined) return keep();
    try {
      await put(storage);
      if (ofItem) full = false;
      catchUp(storage);
    } catch (error) {
      const quota = isQuota(error);
      if (ofItem) full = quota;
      tell(notice?.() ?? (quota ? NO_ROOM : NO_STORAGE));
      await keep();
    }
  };
  /** What this visit kept in memory, else what the browser has. */
  const read = async (load: (storage: AppStorage) => Promise<unknown>, failed?: () => void): Promise<unknown> => {
    const kept = await load(memory);
    if (kept !== undefined) return kept;
    try {
      return await load((await real) ?? memory);
    } catch {
      failed?.();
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
        tell(held?.notice ?? lasting);
        return [];
      }
    },
    profileUnread: () => unopened || (held !== undefined && held.aside === undefined),
    profileOwed: () => owed.has(PROFILE),
    loadProfile: () =>
      read(
        (s) => s.loadProfile(),
        () => {
          // It may be perfectly good: the next start reads it again.
          held = { notice: NOT_LOADED };
          tell(NOT_LOADED);
        },
      ),
    loadFile: (id) => read((s) => s.loadFile(id)),
    loadPiece: (id) => read((s) => s.loadPiece(id)),
    // Writes and deletions reach the storage in the order they were asked for: each waits for it to be open, and for nothing else.
    putItem(item, file, piece) {
      const id = itemIdOf(item);
      return asking(id, () =>
        write(
          async (s) => {
            // An item kept in memory brings its file and piece along once there is room for it.
            const kept = memory.peek(id);
            await s.putItem(item, file ?? kept.file, piece ?? kept.piece);
            // An earlier write of it may have been refused in the meantime: what that one brought is not in the storage yet.
            const late = memory.peek(id);
            const lateFile = file === undefined && late.file !== kept.file ? late.file : undefined;
            const latePiece = piece === undefined && late.piece !== kept.piece ? late.piece : undefined;
            if (lateFile !== undefined || latePiece !== undefined) await s.putItem(item, lateFile, latePiece);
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
        // Done at once, so not waited for.
        void memory.deleteItem(id);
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
      asking(PROFILE, (newest) =>
        write(
          async (s) => {
            if (held !== undefined) {
              try {
                await release();
              } catch (error) {
                // No write follows that would have the items tried again.
                if ([...owed.keys()].some((key) => key !== PROFILE)) catchUp(s);
                throw error;
              }
              // A newer profile asked for during the wait is the one to write.
              if (!newest()) return;
            }
            await s.putProfile(doc);
            owed.delete(PROFILE);
            await memory.putProfile(undefined);
          },
          () => {
            owed.set(PROFILE, doc);
            return memory.putProfile(doc);
          },
          false,
          () => held?.notice,
        ),
      ),
    keepRejectedProfile: (doc) =>
      write(
        (s) => {
          held = { aside: () => s.keepRejectedProfile(doc) };
          return release();
        },
        // Nothing to keep in memory: the old profile stays where it is.
        () => Promise.resolve(),
        false,
        () => held?.notice,
      ),
    close() {
      closed = true;
      void real.then((s) => s?.close());
    },
  };
}
