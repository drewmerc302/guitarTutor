import { itemIdOf, type AppStorage } from "./types";

const DB_NAME = "guitar-tutor";
const DB_VERSION = 1;
/** Library items, their files, their prepared pieces, and the profile document: apart, so that listing reads no file. */
const STORES = ["items", "files", "pieces", "profile"] as const;
type StoreName = (typeof STORES)[number];

/** Keys of the profile store: the document, and one that could not be read. */
const CURRENT = "current";
const REJECTED = "rejected";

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

/** Opens the browser's database. Rejects when the browser does not allow it. */
export async function openIndexedDb(factory: IDBFactory): Promise<AppStorage> {
  const db = await open(factory);
  // Another tab wants to upgrade: let go, and later saves fail over to memory.
  db.onversionchange = () => db.close();

  /** Runs `work` in one transaction and resolves with its request's result once everything is written. */
  const run = <T>(stores: StoreName[], mode: IDBTransactionMode, work: (tx: IDBTransaction) => IDBRequest<T> | undefined): Promise<T | undefined> =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const fail = (): void => reject(tx.error ?? new Error("the database refused"));
      tx.onabort = fail;
      tx.onerror = fail;
      const request = work(tx);
      tx.oncomplete = () => resolve(request?.result);
      // Asks for the write now rather than when the page is next idle: it may be going away.
      if (mode === "readwrite") tx.commit();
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
      await run(["profile"], "readwrite", (tx) => {
        tx.objectStore("profile").put(doc, REJECTED);
        return undefined;
      });
    },
    close: () => db.close(),
  };
}
