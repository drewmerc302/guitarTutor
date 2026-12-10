import type { ImportReport } from "@gt/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_TIMEOUT_MS, createImportHost, type ImportHost, type WorkerLike } from "../../src/harness/importHost";
import type { PreparedPiece, WorkerReply, WorkerRequest } from "../../src/harness/protocol";

/** A worker the test drives by hand. */
class FakeWorker implements WorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  readonly posted: { message: WorkerRequest; transfer: Transferable[] | undefined }[] = [];
  terminated = false;
  throwOnPost = false;

  postMessage(message: unknown, transfer?: Transferable[]): void {
    if (this.throwOnPost) throw new Error("DataCloneError");
    this.posted.push({ message: message as WorkerRequest, transfer });
  }

  terminate(): void {
    this.terminated = true;
  }

  /** The id of the last request posted. */
  get lastId(): number {
    const last = this.posted[this.posted.length - 1];
    if (last === undefined) throw new Error("nothing posted");
    return last.message.id;
  }

  reply(data: WorkerReply): void {
    this.onmessage?.({ data });
  }
}

const REPORT = { format: "alphatex", tracks: [], defaultTrackId: "t0", confidence: { sequence: 1, timing: 1, articulation: 1 }, issues: [] } as unknown as ImportReport;
const PIECE = { timeline: {}, track: [], resolved: [], key: { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" } } as unknown as PreparedPiece;

function rig() {
  const workers: FakeWorker[] = [];
  const host: ImportHost = createImportHost({
    createWorker: () => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
  });
  return { host, workers };
}

const bytes = (): Uint8Array => new Uint8Array([1, 2, 3, 4]);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("import host", () => {
  it("the kill is 10 seconds", () => {
    expect(IMPORT_TIMEOUT_MS).toBe(10_000);
  });

  it("passes a successful import through, posting the bytes as a transfer to a fresh worker", async () => {
    const { host, workers } = rig();
    const data = bytes();
    const result = host.importFile(data, "a.atex");
    const w = workers[0] as FakeWorker;
    expect(w.posted).toHaveLength(1);
    const sent = w.posted[0];
    expect(sent?.message).toMatchObject({ type: "import", filename: "a.atex" });
    expect(sent?.transfer).toEqual([data.buffer]);
    w.reply({ id: w.lastId, type: "import", ok: true, report: REPORT, ms: 12 });
    await expect(result).resolves.toMatchObject({ ok: true, report: REPORT });
    expect(w.terminated).toBe(false);
  });

  it("passes a typed failure through", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.gp");
    const w = workers[0] as FakeWorker;
    w.reply({ id: w.lastId, type: "import", ok: false, reason: "corrupt-file", detail: "bad", ms: 3 });
    await expect(result).resolves.toMatchObject({ ok: false, reason: "corrupt-file" });
  });

  it("starts a fresh worker for every file", async () => {
    const { host, workers } = rig();
    const first = host.importFile(bytes(), "a.atex");
    const w0 = workers[0] as FakeWorker;
    w0.reply({ id: w0.lastId, type: "import", ok: true, report: REPORT, ms: 1 });
    await first;
    const second = host.importFile(bytes(), "b.atex");
    expect(workers).toHaveLength(2);
    expect(w0.terminated).toBe(true);
    const w1 = workers[1] as FakeWorker;
    w1.reply({ id: w1.lastId, type: "import", ok: true, report: REPORT, ms: 1 });
    await expect(second).resolves.toMatchObject({ ok: true });
  });

  it("terminates a worker that never answers at 10 s and reports import-timeout", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    let settled = false;
    void result.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    expect(w.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toMatchObject({ ok: false, reason: "import-timeout" });
    expect(w.terminated).toBe(true);
  });

  it("a worker that closes itself without a word is reported at the kill as import-timeout (browsers send no event)", async () => {
    const { host } = rig();
    const result = host.importFile(bytes(), "a.atex");
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    await expect(result).resolves.toMatchObject({ ok: false, reason: "import-timeout" });
  });

  it("an error event is a failed import, too-complex, saying the worker died, and the worker is terminated", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    w.onerror?.({ message: "out of memory" });
    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, reason: "too-complex" });
    expect(outcome.ok ? "" : outcome.detail).toMatch(/worker died/i);
    expect(w.terminated).toBe(true);
  });

  it("a messageerror event is a failed import the same way", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    (workers[0] as FakeWorker).onmessageerror?.({});
    await expect(result).resolves.toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("a postMessage that throws, or a worker that cannot be created, is a failed import and never throws", async () => {
    const throwing: FakeWorker[] = [];
    const a = createImportHost({
      createWorker: () => {
        const w = new FakeWorker();
        w.throwOnPost = true;
        throwing.push(w);
        return w;
      },
    });
    await expect(a.importFile(bytes(), "a.atex")).resolves.toMatchObject({ ok: false, reason: "too-complex" });
    expect(throwing[0]?.terminated).toBe(true);
    const b = createImportHost({
      createWorker: () => {
        throw new Error("no workers here");
      },
    });
    await expect(b.importFile(bytes(), "a.atex")).resolves.toMatchObject({ ok: false, reason: "too-complex" });
  });

  it("ignores messages that arrive after the worker was terminated", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    const id = w.lastId;
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    const outcome = await result;
    w.reply({ id, type: "import", ok: true, report: REPORT, ms: 1 });
    w.onerror?.({ message: "late" });
    expect(outcome).toMatchObject({ ok: false, reason: "import-timeout" });
    // The terminated worker is not used for a prepare either.
    await expect(host.prepare("t0")).resolves.toMatchObject({ ok: false });
    expect(w.posted).toHaveLength(1);
  });

  it("a new file cancels the previous request: it resolves cancelled, its worker dies, its late reply is ignored", async () => {
    const { host, workers } = rig();
    const first = host.importFile(bytes(), "a.atex");
    const w0 = workers[0] as FakeWorker;
    const firstId = w0.lastId;
    const second = host.importFile(bytes(), "b.atex");
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect(w0.terminated).toBe(true);
    const w1 = workers[1] as FakeWorker;
    w0.reply({ id: firstId, type: "import", ok: true, report: REPORT, ms: 1 });
    w1.reply({ id: w1.lastId, type: "import", ok: true, report: { ...REPORT, defaultTrackId: "second" }, ms: 1 });
    const outcome = await second;
    expect(outcome.ok && outcome.report.defaultTrackId).toBe("second");
  });

  it("cancel() resolves the pending request as cancelled and terminates the worker", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    host.cancel();
    await expect(result).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect((workers[0] as FakeWorker).terminated).toBe(true);
    // No timer is left to fire a second outcome.
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS * 2);
  });

  it("prepare goes to the worker that imported the file and passes the piece through", async () => {
    const { host, workers } = rig();
    const imported = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    w.reply({ id: w.lastId, type: "import", ok: true, report: REPORT, ms: 1 });
    await imported;
    const prepared = host.prepare("t0");
    expect(w.posted[1]?.message).toMatchObject({ type: "prepare", trackId: "t0" });
    w.reply({ id: w.lastId, type: "prepare", ok: true, prepared: PIECE, ms: 5 });
    await expect(prepared).resolves.toMatchObject({ ok: true, prepared: PIECE });
    expect(workers).toHaveLength(1);
  });

  it("a prepare that never answers is killed at 10 s as import-timeout; a later prepare has no worker", async () => {
    const { host, workers } = rig();
    const imported = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    w.reply({ id: w.lastId, type: "import", ok: true, report: REPORT, ms: 1 });
    await imported;
    const prepared = host.prepare("t0");
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    await expect(prepared).resolves.toMatchObject({ ok: false, reason: "import-timeout" });
    expect(w.terminated).toBe(true);
    await expect(host.prepare("t1")).resolves.toMatchObject({ ok: false });
  });

  it("a new prepare cancels the previous one", async () => {
    const { host, workers } = rig();
    const imported = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    w.reply({ id: w.lastId, type: "import", ok: true, report: REPORT, ms: 1 });
    await imported;
    const first = host.prepare("t0");
    const firstId = w.lastId;
    const second = host.prepare("t1");
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    w.reply({ id: firstId, type: "prepare", ok: true, prepared: PIECE, ms: 1 });
    w.reply({ id: w.lastId, type: "prepare", ok: true, prepared: PIECE, ms: 1 });
    await expect(second).resolves.toMatchObject({ ok: true });
    expect(w.terminated).toBe(false);
  });

  it("dispose terminates the worker", () => {
    const { host, workers } = rig();
    void host.importFile(bytes(), "a.atex");
    host.dispose();
    expect((workers[0] as FakeWorker).terminated).toBe(true);
  });
});
