import { itemIdOf, type AppStorage } from "./types";

const DB_NAME = "guitar-tutor";
const DB_VERSION = 1;
/** Library items, their files, their prepared pieces, and the profile document: apart, so that listing reads no file. */
const STORES = ["items", "files", "pieces", "profile"] as const;
type StoreName = (typeof STORES)[number];

/** Keys of the profile store: the document, and one that could not be read. Any after the first go under this name with their date. */
const CURRENT = "current";
const REJECTED = "rejected";

/** Longest wait for a lost connection to open again, ms. */
const REOPEN_TIMEOUT_MS = 5000;

function open(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("the database could not be opened"));
  });
}

/** Opens the browser's database. Rejects when the browser does not allow it. `now` is the time of day, ms since 1970. */
export async function openIndexedDb(factory: IDBFactory, now: () => number): Promise<AppStorage> {
  /** The connection; `undefined` once it is lost, until the next read or write has opened it again. */
  let db: IDBDatabase | undefined;
  let closed = false;
  const use = (opened: IDBDatabase): void => {
    db = opened;
    const lost = (): void => {
      if (db === opened) db = undefined;
    };
    // The browser closed it: Safari may, while the page is in the background.
    opened.onclose = lost;
    // Another tab wants to upgrade: let go. Opening this version again is then refused, and later saves fail over to memory.
    opened.onversionchange = () => {
      opened.close();
      lost();
    };
  };
  use(await open(factory));

  /** What waits for the connection to open again, in the order it was asked for. */
  let waiting: { start(on: IDBDatabase): void; refuse(error: unknown): void }[] = [];
  const takeWaiting = (): typeof waiting => {
    const all = waiting;
    waiting = [];
    return all;
  };
  const refuseWaiting = (error: unknown): void => {
    for (const w of takeWaiting()) w.refuse(error);
  };
  let opening = false;
  const reopen = (): void => {
    if (opening) return;
    opening = true;
    // One that never answers must not hold a save for good: refused, it is kept in memory, and the next one opens again.
    const timer = setTimeout(() => {
      opening = false;
      refuseWaiting(new Error("the database did not open again"));
    }, REOPEN_TIMEOUT_MS);
    const over = (): void => {
      clearTimeout(timer);
      opening = false;
    };
    open(factory).then(
      (opened) => {
        over();
        // Too late: the storage was closed, or a later try was quicker.
        if (closed || db !== undefined) {
          opened.close();
          return;
        }
        use(opened);
        for (const w of takeWaiting()) w.start(opened);
      },
      (error: unknown) => {
        over();
        refuseWaiting(error);
      },
    );
  };

  /** A transaction on the connection, or `undefined` when the connection is gone. */
  const begin = (stores: StoreName[], mode: IDBTransactionMode): IDBTransaction | undefined => {
    if (db === undefined) return undefined;
    try {
      return db.transaction(stores, mode);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "InvalidStateError")) throw error;
      db = undefined;
      return undefined;
    }
  };

  /**
   * Runs `work` in one transaction and resolves with its request's result once everything is written. The transaction starts in this very call
   * when there is a connection, since the page may be going away. Only one that could not start waits for a new connection: one that started
   * and failed is not tried again.
   */
  const run = <T>(stores: StoreName[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | undefined): Promise<T | undefined> =>
    new Promise((resolve, reject) => {
      const start = (tx: IDBTransaction): void => {
        // An error is always followed by an abort, and only then does the transaction say what was wrong.
        tx.onabort = () => reject(tx.error ?? new Error("the database refused"));
        const request = work(tx);
        tx.oncomplete = () => resolve(request?.result);
        // Asks for the write now rather than when the page is next idle: it may be going away.
        if (mode === "readwrite") tx.commit();
      };
      if (closed) throw new Error("the storage is closed");
      const tx = begin(stores, mode);
      if (tx !== undefined) {
        start(tx);
        return;
      }
      waiting.push({
        start(on) {
          try {
            start(on.transaction(stores, mode));
          } catch (error) {
            reject(error as Error);
          }
        },
        refuse: reject,
      });
      reopen();
    });
  const read = (store: StoreName, key: string): Promise<unknown> => run<unknown>([store], "readonly", (tx) => tx.objectStore(store).get(key));

  return {
    loadItems: async () => (await run<unknown[]>(["items"], "readonly", (tx) => tx.objectStore("items").getAll())) ?? [],
    loadProfile: () => read("profile", CURRENT),
    loadFile: (id) => read("files", id),
    loadPiece: (id) => read("pieces", id),
    async putItem(item, file, piece) {
      const id = itemIdOf(item);
      await run(["items", "files", "pieces"], "readwrite", (tx) => {
        if (file !== undefined) tx.objectStore("files").put(file, id);
        if (piece !== undefined) tx.objectStore("pieces").put(piece, id);
        tx.objectStore("items").put(item, id);
        return undefined;
      });
    },
    async deleteItem(id) {
      await run(["items", "files", "pieces"], "readwrite", (tx) => {
        for (const store of ["items", "files", "pieces"]) tx.objectStore(store).delete(id);
        return undefined;
      });
    },
    async putProfile(doc) {
      await run(["profile"], "readwrite", (tx) => {
        tx.objectStore("profile").put(doc, CURRENT);
        return undefined;
      });
    },
    async keepRejectedProfile(doc) {
      // Every one put aside so far: their keys all sort from the first one's on.
      const aside = (await run<unknown[]>(["profile"], "readonly", (tx) => tx.objectStore("profile").getAll(IDBKeyRange.lowerBound(REJECTED)))) ?? [];
      // It is read again at every start until a new profile is saved over it: one copy is enough.
      const text = JSON.stringify(doc);
      if (aside.some((kept) => JSON.stringify(kept) === text)) return;
      const key = aside.length === 0 ? REJECTED : `${REJECTED}-${new Date(now()).toISOString()}`;
      await run(["profile"], "readwrite", (tx) => {
        // `add` fails where `put` would write over one that is there.
        tx.objectStore("profile").add(doc, key);
        return undefined;
      });
    },
    close() {
      closed = true;
      db?.close();
      db = undefined;
      refuseWaiting(new Error("the storage is closed"));
    },
  };
}
