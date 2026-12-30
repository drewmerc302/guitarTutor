import { exportProfile } from "@gt/persistence";
import { describe, expect, it } from "vitest";
import { newProfile } from "../../src/session/defaults";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { createFallbackStorage } from "../../src/session/storage/fallback";
import { openIndexedDb } from "../../src/session/storage/indexedDb";
import { itemIdOf, type AppStorage, type StoredItem, type StoredPiece } from "../../src/session/storage/types";
import { BLUES, importFixture, must, pendingRig, sessionRig } from "./rig";

/** Memory storage whose profile writes are counted and can be made to fail. */
interface Watched extends AppStorage {
  writes: unknown[];
  rejected: unknown[];
  full: boolean;
}

function watched(): Watched {
  const base = createMemoryStorage();
  const full = (): Promise<never> => Promise.reject(new DOMException("no room", "QuotaExceededError"));
  const s: Watched = {
    ...base,
    writes: [],
    rejected: [],
    full: false,
    putProfile(doc: unknown) {
      if (s.full) return full();
      s.writes.push(doc);
      return base.putProfile(doc);
    },
    putItem: (item, file, piece) => (s.full ? full() : base.putItem(item, file, piece)),
    keepRejectedProfile(doc: unknown) {
      s.rejected.push(doc);
      return Promise.resolve();
    },
  };
  return s;
}

describe("saving the profile", () => {
  it("waits for a pause in the changes and writes them once", async () => {
    const storage = watched();
    const { session, world } = await sessionRig({ storage });
    for (let i = 0; i < 20; i++) {
      session.shell.commands.setLatency(i);
      world.advance(10);
    }
    expect(storage.writes.length).toBe(0);
    world.seconds(3);
    await Promise.resolve();
    expect(storage.writes).toMatchObject([{ settings: { latencyMs: 19 } }]);
  });

  it("writes the last change at once when the page goes away", async () => {
    const storage = watched();
    const { session } = await sessionRig({ storage });
    session.shell.commands.setLatency(77);
    await session.flush();
    expect(storage.writes).toMatchObject([{ settings: { latencyMs: 77 } }]);
    await session.flush();
    expect(storage.writes.length).toBe(1);
  });

  it("keeps the last change when the database drops the write of a page that is going away", async () => {
    const unsaved = { text: null as string | null };
    const storage = watched();
    const first = await sessionRig({ storage, unsaved });
    must(first.session.practice.commands.logSession(20, "Scales"));
    await first.session.flush();
    expect(unsaved.text).toBeNull();
    storage.putProfile = () => new Promise<void>(() => undefined);
    first.session.shell.commands.setLatency(-45);
    void first.session.flush();

    const next = watched();
    next.loadProfile = storage.loadProfile;
    const second = await sessionRig({ storage: next, unsaved });
    expect(second.session.shell.getState().settings.latencyMs).toBe(-45);
    expect(second.session.practice.getState().log.todayMinutes).toBe(20);
    await second.session.flush();
    expect(next.writes).toMatchObject([{ settings: { latencyMs: -45 } }]);
    expect(unsaved.text).toBeNull();
  });

  it("leaves the unsaved copy for the next start when the database had no room for the profile", async () => {
    const unsaved = { text: null as string | null };
    const storage = watched();
    const first = await sessionRig({ storage, unsaved });
    storage.full = true;
    first.session.shell.commands.setLatency(-45);
    await first.session.flush();
    expect(unsaved.text).toContain("-45");
    storage.full = false;
    const second = await sessionRig({ storage, unsaved });
    expect(second.session.shell.getState().settings.latencyMs).toBe(-45);
    await second.session.flush();
    expect(storage.writes).toMatchObject([{ settings: { latencyMs: -45 } }]);
    expect(unsaved.text).toBeNull();
  });

  it("goes by the database when what was left unsaved cannot be read", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    first.session.shell.commands.setLatency(33);
    await first.session.flush();
    const { session } = await sessionRig({ storage, unsaved: { text: "{broken" } });
    expect(session.shell.getState().settings.latencyMs).toBe(33);
  });

  it("keeps a change made before the profile was read, on top of what was saved", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    must(first.session.practice.commands.logSession(30, "Songs"));
    await first.session.flush();
    const r = pendingRig({ storage });
    r.session.shell.commands.setHandedness("left");
    await r.session.ready;
    expect(r.session.practice.getState().log.todayMinutes).toBe(30);
    expect(r.session.shell.getState().settings.handedness).toBe("left");
  });

  it("puts a profile it cannot read aside instead of writing over it", async () => {
    const storage = watched();
    const strange = { schemaVersion: 99, precious: true };
    await storage.putProfile(strange);
    const { session } = await sessionRig({ storage });
    expect(storage.rejected).toEqual([strange]);
    expect(session.shell.getState().storageNotice ?? session.shell.getState().toast?.text).toMatch(/could not be read/);
  });

  it("skips a library item that is damaged and shows the others", async () => {
    const storage = createMemoryStorage();
    const first = await sessionRig({ storage });
    await importFixture(first, BLUES);
    const load = storage.loadItems.bind(storage);
    storage.loadItems = async () => [null, 5, { kind: "song", entry: {} }, ...(await load())];
    const { session } = await sessionRig({ storage });
    expect(session.library.getState().total).toBe(1);
  });
});

describe("without storage", () => {
  it.each([
    ["refused", (): Promise<AppStorage> => Promise.reject(new DOMException("no", "SecurityError"))],
    ["throwing", (): Promise<AppStorage> => { throw new Error("no indexedDB"); }],
  ])("%s: everything works for the visit and it says so", async (_, openStorage) => {
    const r = await sessionRig({ openStorage });
    expect(r.session.shell.getState().storageNotice).toMatch(/not.*save/i);
    const id = await importFixture(r, BLUES);
    must(await r.session.library.commands.openItem(id));
    expect(r.session.play.getState().status).toBe("ready");
    expect(r.session.library.getState().status).toBe("ready");
  });

  it.each([
    ["never answers", (): Promise<AppStorage> => new Promise<AppStorage>(() => undefined)],
    ["opens and then never answers", (): Promise<AppStorage> => Promise.resolve({ ...createMemoryStorage(), loadProfile: () => new Promise(() => undefined) })],
  ])("does not wait for ever for a storage that %s", async (_, openStorage) => {
    const r = pendingRig({ openStorage });
    expect(r.session.library.getState().status).toBe("loading");
    r.world.seconds(10);
    await r.session.ready;
    expect(r.session.library.getState().status).toBe("ready");
    expect(r.session.shell.getState().storageNotice).not.toBeNull();
  });

  it("keeps a song for the visit when there is no room left, and says so", async () => {
    const storage = watched();
    const r = await sessionRig({ storage });
    storage.full = true;
    const id = await importFixture(r, BLUES);
    expect(r.session.shell.getState().storageNotice).toMatch(/room/);
    must(await r.session.library.commands.openItem(id));
    expect(r.session.play.getState().status).toBe("ready");
  });

  it("moves what it kept for the visit into the storage once there is room, and reads it from there", async () => {
    const real = watched();
    const storage = createFallbackStorage({ open: () => Promise.resolve(real), setTimeout: () => 0, clearTimeout: () => undefined, onNotice: () => undefined });
    const piece = (trackId: string) => ({ version: 1, trackId, piece: {} }) as unknown as StoredPiece;
    const item = { kind: "exercise", id: "x" } as unknown as StoredItem;
    real.full = true;
    await storage.putItem(item, new Uint8Array([1, 2]), piece("old"));
    real.full = false;
    await storage.putItem(item, undefined, piece("new"));
    expect(await real.loadFile("x")).toEqual(new Uint8Array([1, 2]));
    expect(await storage.loadPiece("x")).toMatchObject({ trackId: "new" });
  });

  it("passes writes and deletions of one item on in the order they were asked for", async () => {
    const calls: string[] = [];
    const real: AppStorage = {
      ...createMemoryStorage(),
      putItem: (item) => Promise.resolve(void calls.push(`put ${(item as { title: string }).title}`)),
      deleteItem: (id) => Promise.resolve(void calls.push(`delete ${id}`)),
    };
    const storage = createFallbackStorage({ open: () => Promise.resolve(real), setTimeout: () => 0, clearTimeout: () => undefined, onNotice: () => undefined });
    const item = (title: string) => ({ kind: "exercise", id: "x", title }) as unknown as StoredItem;
    const piece = { version: 1, trackId: "t", piece: {} } as unknown as StoredPiece;
    await Promise.all([storage.putItem(item("1")), storage.deleteItem("x"), storage.putItem(item("2"), new Uint8Array([1]), piece), storage.putItem(item("3")), storage.putItem(item("4"), undefined, piece)]);
    expect(calls).toEqual(["put 1", "delete x", "put 2", "put 3", "put 4"]);
  });

  it("opens a lost database connection again, and tries nothing twice that had started", async () => {
    const calls: string[] = [];
    const state = { opened: 0, lost: false, refuses: false };
    /** Just enough of a database for `putProfile`: a write is answered by the transaction's commit. */
    const factory = {
      open() {
        state.opened++;
        state.lost = false;
        const transaction = () => {
          if (state.lost) throw new DOMException("the connection is closing", "InvalidStateError");
          const tx = {
            error: state.refuses ? new DOMException("no room", "QuotaExceededError") : null,
            objectStore: () => ({ put: (doc: string) => void calls.push(doc) }),
            commit: () => queueMicrotask(() => (state.refuses ? tx.onabort() : tx.oncomplete())),
            onabort: () => undefined,
            oncomplete: () => undefined,
          };
          return tx;
        };
        const request = { result: { transaction, close: () => undefined }, onsuccess: () => undefined };
        queueMicrotask(() => request.onsuccess());
        return request;
      },
    } as unknown as IDBFactory;
    const storage = await openIndexedDb(factory, () => 0);
    void storage.putProfile("at once");
    expect(calls).toEqual(["at once"]);
    state.lost = true;
    await Promise.all([storage.putProfile("a"), storage.putProfile("b")]);
    expect(calls).toEqual(["at once", "a", "b"]);
    expect(state.opened).toBe(2);
    state.refuses = true;
    await expect(storage.putProfile("c")).rejects.toMatchObject({ name: "QuotaExceededError" });
    expect(calls).toEqual(["at once", "a", "b", "c"]);
    state.lost = true;
    const late = storage.putProfile("d");
    storage.close();
    await expect(late).rejects.toThrow(/closed/);
    expect(calls).not.toContain("d");
  });
});

describe("when there is room again", () => {
  /** A storage with no room for the items in `refused`, nor for a profile while `full`, that will not delete those in `stuck`; the fallback over it, and what it last told. */
  function cramped() {
    const base = createMemoryStorage();
    const refused = new Set<string>();
    const stuck = new Set<string>();
    const noRoom = (): Promise<never> => Promise.reject(new DOMException("no room", "QuotaExceededError"));
    const state = { full: false, notice: null as string | null };
    const real: AppStorage = {
      ...base,
      putItem: (item, file, piece) => (refused.has(itemIdOf(item)) ? noRoom() : base.putItem(item, file, piece)),
      putProfile: (doc) => (state.full ? noRoom() : base.putProfile(doc)),
      // A deletion is answered after what was asked before it, as the browser's storage answers.
      deleteItem: async (id) => {
        await settled();
        return stuck.has(id) ? noRoom() : base.deleteItem(id);
      },
    };
    const storage = createFallbackStorage({
      open: () => Promise.resolve(real),
      setTimeout: () => 0,
      clearTimeout: () => undefined,
      onNotice: (text) => void (state.notice = text),
    });
    return { base, real, refused, stuck, storage, state };
  }
  const item = (id: string, title = id) => ({ kind: "exercise", id, title }) as unknown as StoredItem;
  /** What follows a write is done out of sight of whoever asked for it. */
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 0));

  it("writes what was kept and takes the notice back, once a deletion has made room", async () => {
    const { base, refused, storage, state } = cramped();
    await storage.putItem(item("old"));
    refused.add("new");
    state.full = true;
    await storage.putItem(item("new"), new Uint8Array([7]));
    await storage.putProfile({ kept: true });
    expect(state.notice).toMatch(/room/);
    refused.clear();
    state.full = false;
    await storage.deleteItem("old");
    await settled();
    expect(await base.loadItems()).toEqual([item("new")]);
    expect(await base.loadFile("new")).toEqual(new Uint8Array([7]));
    expect(await base.loadProfile()).toEqual({ kept: true });
    expect(state.notice).toBeNull();
    // Nothing is left that would be read in place of the storage.
    await base.putProfile({ kept: "later" });
    expect(await storage.loadProfile()).toEqual({ kept: "later" });
  });

  it("keeps the file of a song whose first write is refused while a second one, without the file, goes through", async () => {
    const { base, real, storage, state } = cramped();
    const file = new Uint8Array([7]);
    real.putItem = async (it, bytes, piece) => {
      await settled();
      // Room for the song, not for its file: until a moment later.
      if (bytes !== undefined && !state.full) {
        state.full = true;
        throw new DOMException("no room", "QuotaExceededError");
      }
      await settled();
      return base.putItem(it, bytes, piece);
    };
    await Promise.all([storage.putItem(item("new"), file), storage.putItem(item("new", "renamed"))]);
    await settled();
    expect(await storage.loadFile("new")).toEqual(file);
    expect(await base.loadItems()).toEqual([item("new", "renamed")]);
    expect(await base.loadFile("new")).toEqual(file);
  });

  it("keeps the notice, and loses nothing, while one item is still too big", async () => {
    const { base, refused, storage, state } = cramped();
    refused.add("big").add("small");
    await storage.putItem(item("big"), new Uint8Array([1]));
    await storage.putItem(item("small"), new Uint8Array([2]));
    refused.delete("small");
    await storage.putProfile({});
    await settled();
    expect(await base.loadItems()).toEqual([item("small")]);
    expect(await storage.loadFile("big")).toEqual(new Uint8Array([1]));
    expect(state.notice).toMatch(/room/);
    refused.clear();
    await storage.putProfile({});
    await settled();
    expect(await base.loadFile("big")).toEqual(new Uint8Array([1]));
    expect(state.notice).toBeNull();
  });

  it("does not bring back an item deleted while it was kept, nor write an older copy over a newer one", async () => {
    const { base, refused, storage, state } = cramped();
    refused.add("gone").add("changed");
    await storage.putItem(item("gone"), new Uint8Array([1]));
    await storage.putItem(item("changed", "before"));
    refused.clear();
    // Asked for together, so that the deletion and the rewrite come while what was kept is being written.
    await Promise.all([storage.putProfile({}), storage.deleteItem("gone"), storage.putItem(item("changed", "after"))]);
    await settled();
    expect(await base.loadItems()).toEqual([item("changed", "after")]);
    expect(await base.loadFile("gone")).toBeUndefined();
    expect(state.notice).toBeNull();
  });

  it("does not bring back an item whose write was refused after its deletion was asked for", async () => {
    const { base, refused, storage, state } = cramped();
    refused.add("x");
    const piece = { version: 1, trackId: "t", piece: {} } as unknown as StoredPiece;
    await Promise.all([storage.putItem(item("x"), new Uint8Array([1]), piece), storage.deleteItem("x")]);
    refused.clear();
    await storage.putProfile({});
    await settled();
    expect(await base.loadItems()).toEqual([]);
    expect(state.notice).toBeNull();
  });

  it("deletes again what the storage refused to delete, and says so until it has", async () => {
    const { base, stuck, storage, state } = cramped();
    await storage.putItem(item("x"), new Uint8Array([1]));
    stuck.add("x");
    await storage.deleteItem("x");
    await storage.putProfile({});
    await settled();
    expect(await base.loadItems()).toEqual([item("x")]);
    expect(state.notice).not.toBeNull();
    stuck.clear();
    await storage.putProfile({});
    await settled();
    expect(await base.loadItems()).toEqual([]);
    expect(await base.loadFile("x")).toBeUndefined();
    expect(state.notice).toBeNull();
  });

  it("does not delete again what has been written since its deletion was refused", async () => {
    const { base, stuck, storage, state } = cramped();
    await storage.putItem(item("x"));
    stuck.add("x");
    await storage.deleteItem("x");
    stuck.clear();
    await storage.putItem(item("x", "back"));
    await settled();
    expect(await base.loadItems()).toEqual([item("x", "back")]);
    expect(state.notice).toBeNull();
  });

  it.each([
    ["the Library list could not be read", "list"],
    ["a profile that could not be read could not be put aside", "aside"],
  ])("keeps saying so for the visit when %s, whatever is saved after", async (_, what) => {
    const { refused, storage, state, real } = cramped();
    const fail = (): Promise<never> => Promise.reject(new DOMException("broken", "UnknownError"));
    if (what === "list") {
      real.loadItems = fail;
      expect(await storage.loadItems()).toEqual([]);
    } else {
      real.keepRejectedProfile = fail;
      await storage.keepRejectedProfile({});
    }
    const said = state.notice;
    expect(said).not.toBeNull();
    await storage.putProfile({});
    await settled();
    expect(state.notice).toBe(said);
    // A refusal that is made good again gives way to the one that is not.
    refused.add("x");
    await storage.putItem(item("x"));
    expect(state.notice).toMatch(/room/);
    refused.clear();
    await storage.putProfile({});
    await settled();
    expect(state.notice).toBe(said);
  });

  const UNREADABLE = { schemaVersion: 99, precious: true };
  const refusal = (name = "UnknownError"): Promise<never> => Promise.reject(new DOMException("refused", name));
  /** `cramped` over a stored profile nobody can read, whose put-aside is refused while `aside` names an error. What reaches the storage is noted in `calls`. */
  async function held(error: string | null = "UnknownError") {
    const rig = cramped();
    await rig.base.putProfile(UNREADABLE);
    const calls: [string, unknown][] = [];
    const aside = { error };
    const put = rig.real.putProfile;
    rig.real.putProfile = (doc) => {
      calls.push(["put", doc]);
      return put(doc);
    };
    rig.real.keepRejectedProfile = (doc) => {
      if (aside.error !== null) return refusal(aside.error);
      calls.push(["aside", doc]);
      return Promise.resolve();
    };
    return { ...rig, calls, aside };
  }

  it("puts aside first and then writes the newest profile, once a deletion has made room", async () => {
    const { base, storage, state, calls, aside } = await held("QuotaExceededError");
    await storage.putItem(item("old"));
    await storage.keepRejectedProfile(UNREADABLE);
    expect(state.notice).toMatch(/could not be put aside.*Deleting a song for good, .* makes room\./);
    await storage.putProfile({ n: 1 });
    await storage.putProfile({ n: 2 });
    expect(calls).toEqual([]);
    expect(await storage.loadProfile()).toEqual({ n: 2 });
    aside.error = null;
    await storage.deleteItem("old");
    await settled();
    expect(calls).toEqual([["aside", UNREADABLE], ["put", { n: 2 }]]);
    expect(await base.loadProfile()).toEqual({ n: 2 });
    expect(state.notice).toBeNull();
  });

  it("saves items, and writes what else is owed, while the profile is held", async () => {
    const { base, refused, storage, state, calls } = await held();
    await storage.keepRejectedProfile(UNREADABLE);
    const said = state.notice;
    await storage.putItem(item("old"));
    await storage.putProfile({ n: 1 });
    refused.add("new");
    await storage.putItem(item("new"));
    expect(state.notice).toMatch(/^There is no room/);
    refused.clear();
    await storage.deleteItem("old");
    await settled();
    expect(await base.loadItems()).toEqual([item("new")]);
    expect(state.notice).toBe(said);
    // A change of settings alone tries the items again too, as it does when nothing is held.
    refused.add("more");
    await storage.putItem(item("more"));
    refused.clear();
    await storage.putProfile({ n: 2 });
    await settled();
    expect(await base.loadItems()).toEqual([item("new"), item("more")]);
    expect(state.notice).toBe(said);
    expect(calls).toEqual([]);
    expect(await base.loadProfile()).toEqual(UNREADABLE);
  });

  it.each([
    ["succeeds", null],
    ["fails", "UnknownError"],
  ])("lets the newest of two profiles win when the put-aside they wait for %s", async (_, error) => {
    const { base, real, storage, calls, aside } = await held();
    await storage.keepRejectedProfile(UNREADABLE);
    const keep = real.keepRejectedProfile;
    let answer = (): void => undefined;
    const answered = new Promise<void>((done) => (answer = done));
    real.keepRejectedProfile = (doc) => answered.then(() => keep(doc));
    aside.error = error;
    const both = Promise.all([storage.putProfile({ n: 1 }), storage.putProfile({ n: 2 })]);
    await settled();
    answer();
    await both;
    await settled();
    expect(calls).toEqual(error === null ? [["aside", UNREADABLE], ["put", { n: 2 }]] : []);
    expect(await base.loadProfile()).toEqual(error === null ? { n: 2 } : UNREADABLE);
    expect(await storage.loadProfile()).toEqual({ n: 2 });
  });

  it("leaves the notice about the Library list when a later try puts the profile aside", async () => {
    const { real, storage, state, aside } = await held();
    real.loadItems = () => refusal();
    await storage.loadItems();
    const list = state.notice;
    await storage.keepRejectedProfile(UNREADABLE);
    expect(state.notice).not.toBe(list);
    aside.error = null;
    await storage.putProfile({ n: 1 });
    await settled();
    expect(state.notice).toBe(list);
  });

  it("leaves a profile it could not put aside as it was, and says what that means", async () => {
    const storage = watched();
    await storage.putProfile(UNREADABLE);
    storage.keepRejectedProfile = () => refusal();
    const { session } = await sessionRig({ storage });
    session.shell.commands.setLatency(12);
    await session.flush();
    await settled();
    expect(await storage.loadProfile()).toBe(UNREADABLE);
    expect(storage.writes).toEqual([UNREADABLE]);
    expect(session.shell.getState().settings.latencyMs).toBe(12);
    expect(session.shell.getState().storageNotice).toBe(
      "Your saved settings and practice log could not be read, and they could not be put aside. They are left as they were, so what you change in your settings and practice log is gone when you close the page.",
    );
  });

  it("says the old profile was put aside once a later try has done it", async () => {
    const storage = watched();
    await storage.putProfile(UNREADABLE);
    const keep = storage.keepRejectedProfile;
    storage.keepRejectedProfile = () => refusal("QuotaExceededError");
    const { session } = await sessionRig({ storage });
    session.shell.commands.setLatency(12);
    await session.flush();
    storage.keepRejectedProfile = keep;
    session.shell.commands.setLatency(13);
    await session.flush();
    await settled();
    expect(storage.rejected).toEqual([UNREADABLE]);
    expect(await storage.loadProfile()).toMatchObject({ settings: { latencyMs: 13 } });
    expect(session.shell.getState().storageNotice).toMatch(/put aside, not deleted/);
  });

  it("puts the stored profile aside before saving over it with what the last page left unsaved", async () => {
    const storage = watched();
    await storage.putProfile(UNREADABLE);
    const order: string[] = [];
    const put = storage.putProfile;
    storage.putProfile = (doc) => {
      order.push("put");
      return put(doc);
    };
    storage.keepRejectedProfile = (doc) => {
      order.push("aside");
      storage.rejected.push(doc);
      return Promise.resolve();
    };
    const left = newProfile();
    const unsaved = { text: exportProfile({ ...left, settings: { ...left.settings, latencyMs: -45 } }) as string | null };
    const { session } = await sessionRig({ storage, unsaved });
    await session.flush();
    expect(order).toEqual(["aside", "put"]);
    expect(storage.rejected).toEqual([UNREADABLE]);
    expect(await storage.loadProfile()).toMatchObject({ settings: { latencyMs: -45 } });
    expect(session.shell.getState().storageNotice).toBeNull();
  });

  const NOT_LOADED =
    "Your saved settings and practice log could not be read this time. They are left as they were, so what you change in your settings and practice log is gone when you close the page. Opening Guitar Tutor again may bring them back.";
  /** A storage holding a good profile that it fails to load while `broken`. */
  async function unloadable() {
    const storage = watched();
    const first = await sessionRig({ storage });
    first.session.shell.commands.setLatency(33);
    await first.session.flush();
    const stored = await storage.loadProfile();
    storage.writes = [];
    const load = storage.loadProfile;
    const state = { broken: true };
    storage.loadProfile = () => (state.broken ? refusal() : load());
    return { storage, stored, state };
  }
  const copyWith = (latencyMs: number): string => {
    const left = newProfile();
    return exportProfile({ ...left, settings: { ...left.settings, latencyMs } });
  };

  it("leaves a profile that failed to load for the next start to read", async () => {
    const { storage, stored, state } = await unloadable();
    const unsaved = { text: null as string | null };
    const { session } = await sessionRig({ storage, unsaved });
    session.shell.commands.setLatency(12);
    await session.flush();
    await settled();
    expect(storage.writes).toEqual([]);
    expect(unsaved.text).toBeNull();
    expect(session.shell.getState().settings.latencyMs).toBe(12);
    expect(session.shell.getState().storageNotice).toBe(NOT_LOADED);
    state.broken = false;
    expect(await storage.loadProfile()).toBe(stored);
    const next = await sessionRig({ storage, unsaved });
    expect(next.session.shell.getState().settings.latencyMs).toBe(33);
    expect(next.session.shell.getState().storageNotice).toBeNull();
  });

  it("starts from the unsaved copy, and keeps it, when the stored profile failed to load", async () => {
    const { storage, stored, state } = await unloadable();
    const text = copyWith(-45);
    const unsaved = { text: text as string | null };
    const { session } = await sessionRig({ storage, unsaved });
    expect(session.shell.getState().settings.latencyMs).toBe(-45);
    session.shell.commands.setLatency(12);
    await session.flush();
    await settled();
    expect(unsaved.text).toBe(text);
    expect(storage.writes).toEqual([]);
    state.broken = false;
    expect(await storage.loadProfile()).toBe(stored);
  });

  it.each([
    ["refused", (): Promise<AppStorage> => Promise.reject(new DOMException("no", "SecurityError"))],
    ["never answers", (): Promise<AppStorage> => new Promise<AppStorage>(() => undefined)],
  ])("neither writes nor clears the unsaved copy when the storage %s", async (_, openStorage) => {
    for (const text of [null, copyWith(-45)]) {
      const unsaved = { text };
      const r = pendingRig({ openStorage, unsaved });
      r.world.seconds(10);
      await r.session.ready;
      r.session.shell.commands.setLatency(12);
      await r.session.flush();
      await settled();
      expect(unsaved.text).toBe(text);
    }
  });

  it.each([
    ["a deletion", false],
    ["an item write", true],
  ])("writes what is owed, and no profile, after %s, when the profile failed to load", async (_, byWrite) => {
    const { base, real, refused, storage, state } = cramped();
    const stored = { good: true };
    await base.putProfile(stored);
    await storage.putItem(item("old"));
    let puts = 0;
    real.putProfile = () => {
      puts++;
      return Promise.resolve();
    };
    real.loadProfile = () => refusal();
    expect(await storage.loadProfile()).toBeUndefined();
    await storage.putProfile({ n: 1 });
    expect(await storage.loadProfile()).toEqual({ n: 1 });
    refused.add("new");
    await storage.putItem(item("new"));
    expect(state.notice).toMatch(/^There is no room/);
    refused.clear();
    if (byWrite) await storage.putItem(item("other"));
    else await storage.deleteItem("old");
    await settled();
    expect(await base.loadItems()).toContainEqual(item("new"));
    expect(state.notice).toBe(NOT_LOADED);
    expect(puts).toBe(0);
    expect(await base.loadProfile()).toBe(stored);
  });

  it.each([
    ["the list first", true],
    ["the profile first", false],
  ])("says the profile's notice when neither could be loaded, %s", async (_, listFirst) => {
    const { real, storage, state } = cramped();
    real.loadItems = () => refusal();
    real.loadProfile = () => refusal();
    const loads = [() => storage.loadItems(), () => storage.loadProfile()];
    for (const load of listFirst ? loads : loads.reverse()) await load();
    expect(state.notice).toBe(NOT_LOADED);
    await storage.putProfile({});
    await settled();
    expect(state.notice).toBe(NOT_LOADED);
  });

  it("keeps the failed put-aside's notice when the Library list fails after it", async () => {
    const { real, storage, state } = await held();
    real.loadItems = () => refusal();
    await storage.keepRejectedProfile(UNREADABLE);
    const said = state.notice;
    await storage.loadItems();
    expect(state.notice).toBe(said);
  });

  it("takes the notice off the screen, and leaves the one about a profile that could not be read", async () => {
    const storage = watched();
    await storage.putProfile({ schemaVersion: 99 });
    const r = await sessionRig({ storage });
    const unread = r.session.shell.getState().storageNotice;
    expect(unread).toMatch(/could not be read/);
    storage.full = true;
    await importFixture(r, BLUES);
    expect(r.session.shell.getState().storageNotice).toMatch(/room/);
    storage.full = false;
    await importFixture(r, BLUES);
    await settled();
    expect(r.session.library.commands.hasRoom()).toBe(true);
    expect(r.session.shell.getState().storageNotice).toBe(unread);
  });
});
