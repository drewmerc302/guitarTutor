import { itemIdOf, type AppStorage, type GoneItem, type StoredItem, type StoredPiece } from "./types";

export interface MemoryStorage extends AppStorage {
  /** An item's file and piece at once: who waits for them may be overtaken. */
  peek(id: string): { file: Uint8Array<ArrayBuffer> | undefined; piece: StoredPiece | undefined };
}

/** Storage that lasts as long as the page: the stand-in when the browser allows none, and the one tests use. */
export function createMemoryStorage(): MemoryStorage {
  const items = new Map<string, StoredItem | GoneItem>();
  const files = new Map<string, Uint8Array<ArrayBuffer>>();
  const pieces = new Map<string, StoredPiece>();
  let profile: unknown;
  return {
    loadItems: () => Promise.resolve([...items.values()]),
    loadProfile: () => Promise.resolve(profile),
    loadFile: (id) => Promise.resolve(files.get(id)),
    loadPiece: (id) => Promise.resolve(pieces.get(id)),
    peek: (id) => ({ file: files.get(id), piece: pieces.get(id) }),
    putItem(item, file, piece) {
      const id = itemIdOf(item);
      items.set(id, item);
      if (file !== undefined) files.set(id, file);
      if (piece !== undefined) pieces.set(id, piece);
      return Promise.resolve();
    },
    deleteItem(id) {
      items.delete(id);
      files.delete(id);
      pieces.delete(id);
      return Promise.resolve();
    },
    putProfile(doc) {
      profile = doc;
      return Promise.resolve();
    },
    keepRejectedProfile: () => Promise.resolve(),
    close() {},
  };
}
