import { describe, expect, it } from "vitest";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { createFallbackStorage } from "../../src/session/storage/fallback";
import type { AppStorage, StoredItem, StoredPiece } from "../../src/session/storage/types";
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

  it("does not wait for ever for a storage that never answers", async () => {
    const r = pendingRig({ openStorage: () => new Promise<AppStorage>(() => undefined) });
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
});
