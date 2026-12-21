import type { ImportReport } from "@gt/contracts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_TIMEOUT_MS, createImportHost, type ImportHost, type ImportOutcome, type PrepareOutcome, type WorkerLike } from "../../src/session/host/importHost";
import type { PreparedPiece, WorkerRequest } from "../../src/session/host/protocol";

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

  /** The prepare requests posted so far, by track id. */
  get preparedTracks(): string[] {
    return this.posted.flatMap((p) => (p.message.type === "prepare" ? [p.message.trackId] : []));
  }

  reply(data: unknown): void {
    this.onmessage?.({ data });
  }
}

const CONFIDENCE = { sequence: 1, timing: 1, articulation: 1 };
const TRACK = { id: "t0", name: "Guitar", strings: 6, tuning: [64, 59, 55, 50, 45, 40], capo: 0, isPercussion: false, noteCount: 12, confidence: CONFIDENCE };
const REPORT = { format: "alphatex", tracks: [TRACK], defaultTrackId: "t0", confidence: CONFIDENCE, issues: [] } as unknown as ImportReport;
const PIECE = {
  timeline: {
    ppq: 960,
    trackId: "t0",
    tempo: { points: [{ tick: 0, bpm: 120, seconds: 0 }] },
    bars: [],
    events: [],
    groups: [],
    chords: [],
    hands: [],
    instrument: { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 },
    endTick: 3840,
    confidence: CONFIDENCE,
  },
  track: [],
  resolved: [],
  key: { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" },
} as unknown as PreparedPiece;

const importOk = (id: number, report: unknown = REPORT): unknown => ({ id, type: "import", ok: true, report, ms: 1 });
const prepareOk = (id: number, prepared: unknown = PIECE): unknown => ({ id, type: "prepare", ok: true, prepared, ms: 1 });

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

/** Imports successfully and returns the live worker. */
async function loaded(): Promise<{ host: ImportHost; w: FakeWorker; workers: FakeWorker[] }> {
  const { host, workers } = rig();
  const imported = host.importFile(bytes(), "a.atex");
  const w = workers[0] as FakeWorker;
  w.reply(importOk(w.lastId));
  await imported;
  return { host, w, workers };
}

/** Whatever the promise has resolved to after the pending microtasks and zero-delay timers ran; `undefined` while it is pending. */
async function settledValue<T>(promise: Promise<T>): Promise<T | undefined> {
  let value: T | undefined;
  void promise.then((v) => {
    value = v;
  });
  await vi.advanceTimersByTimeAsync(0);
  return value;
}

/** U+202E and U+2067, built from their code points so the source holds no bidi character. */
const RLO = String.fromCharCode(0x202e);
const RLI = String.fromCharCode(0x2067);
/** True for a control or bidi/format character. */
const unsafe = (c: string): boolean => {
  const n = c.codePointAt(0) ?? 0;
  return n < 0x20 || (n >= 0x7f && n <= 0x9f) || (n >= 0x202a && n <= 0x202e) || (n >= 0x2066 && n <= 0x2069) || n === 0x200e || n === 0x200f;
};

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
    w.reply(importOk(w.lastId));
    await expect(result).resolves.toMatchObject({ ok: true, report: REPORT });
    expect(w.terminated).toBe(false);
  });

  it("after a success the worker is not terminated 20 s later and no timer is left", async () => {
    const { w } = await loaded();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(w.terminated).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes a typed failure through", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.gp");
    const w = workers[0] as FakeWorker;
    w.reply({ id: w.lastId, type: "import", ok: false, reason: "corrupt-file", detail: "bad", ms: 3 });
    await expect(result).resolves.toMatchObject({ ok: false, reason: "corrupt-file", detail: "bad" });
  });

  it("terminates the worker of a refused import: it can never be used, and a prepare says the file must be reloaded", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.gp");
    const w = workers[0] as FakeWorker;
    w.reply({ id: w.lastId, type: "import", ok: false, reason: "too-complex", detail: "too-complex", ms: 3 });
    await result;
    expect(w.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const prepared = await host.prepare("t0");
    expect(prepared).toMatchObject({ ok: false });
    expect(prepared.ok ? "" : prepared.detail).toMatch(/reloaded/i);
    expect(w.posted).toHaveLength(1);
  });

  it("starts a fresh worker for every file", async () => {
    const { host, workers } = rig();
    const first = host.importFile(bytes(), "a.atex");
    const w0 = workers[0] as FakeWorker;
    w0.reply(importOk(w0.lastId));
    await first;
    const second = host.importFile(bytes(), "b.atex");
    expect(workers).toHaveLength(2);
    expect(w0.terminated).toBe(true);
    const w1 = workers[1] as FakeWorker;
    w1.reply(importOk(w1.lastId));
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
    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, reason: "import-timeout" });
    expect(outcome.ok ? "" : outcome.detail).toMatch(/10 s/);
    expect(w.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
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
    expect(vi.getTimerCount()).toBe(0);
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

  it("an error event after a success marks the worker dead: it is terminated and the next prepare says the file must be reloaded", async () => {
    const { host, w } = await loaded();
    w.onerror?.({ message: "died while idle" });
    expect(w.terminated).toBe(true);
    const prepared = await host.prepare("t0");
    expect(prepared).toMatchObject({ ok: false });
    expect(prepared.ok ? "" : prepared.detail).toMatch(/reloaded/i);
    expect(w.posted).toHaveLength(1);
  });

  it("a messageerror after a success marks the worker dead the same way", async () => {
    const { host, w } = await loaded();
    w.onmessageerror?.({});
    expect(w.terminated).toBe(true);
    await expect(host.prepare("t0")).resolves.toMatchObject({ ok: false });
  });

  it("a message from a terminated worker cannot resolve a newer request, even one carrying its id", async () => {
    const { host, workers } = rig();
    const first = host.importFile(bytes(), "a.atex");
    const w0 = workers[0] as FakeWorker;
    const stale = w0.onmessage; // a message already queued when the worker was killed
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    await expect(first).resolves.toMatchObject({ ok: false, reason: "import-timeout" });
    const second = host.importFile(bytes(), "b.atex");
    const w1 = workers[1] as FakeWorker;
    stale?.({ data: importOk(w1.lastId, { ...REPORT, defaultTrackId: "stale" }) });
    expect(await settledValue(second)).toBeUndefined();
    w1.reply(importOk(w1.lastId, { ...REPORT, defaultTrackId: "fresh" }));
    const outcome = await second;
    expect(outcome.ok && outcome.report.defaultTrackId).toBe("fresh");
  });

  it("a new file cancels the previous request: it resolves cancelled, its worker dies, its late reply cannot resolve the new one", async () => {
    const { host, workers } = rig();
    const first = host.importFile(bytes(), "a.atex");
    const w0 = workers[0] as FakeWorker;
    const firstId = w0.lastId;
    const stale = w0.onmessage;
    const second = host.importFile(bytes(), "b.atex");
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect(w0.terminated).toBe(true);
    const w1 = workers[1] as FakeWorker;
    stale?.({ data: importOk(firstId) });
    w0.reply(importOk(firstId));
    expect(await settledValue(second)).toBeUndefined();
    w1.reply(importOk(w1.lastId, { ...REPORT, defaultTrackId: "second" }));
    const outcome = await second;
    expect(outcome.ok && outcome.report.defaultTrackId).toBe("second");
  });

  it("cancel() resolves the pending request as cancelled, terminates the worker and leaves no timer", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    host.cancel();
    await expect(result).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect((workers[0] as FakeWorker).terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dispose() in the middle of a request resolves it as cancelled and terminates the worker", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    host.dispose();
    await expect(result).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect((workers[0] as FakeWorker).terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("dispose() in the middle of a prepare resolves it as cancelled", async () => {
    const { host, w } = await loaded();
    const prepared = host.prepare("t0");
    host.dispose();
    await expect(prepared).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect(w.terminated).toBe(true);
  });

  it("the host stays usable after dispose: the next file gets a fresh worker", async () => {
    const { host, workers } = rig();
    void host.importFile(bytes(), "a.atex");
    host.dispose();
    const next = host.importFile(bytes(), "b.atex");
    const w1 = workers[1] as FakeWorker;
    w1.reply(importOk(w1.lastId));
    await expect(next).resolves.toMatchObject({ ok: true });
  });

  it("prepare goes to the worker that imported the file and passes the piece through", async () => {
    const { host, w, workers } = await loaded();
    const prepared = host.prepare("t0");
    expect(w.posted[1]?.message).toMatchObject({ type: "prepare", trackId: "t0" });
    w.reply(prepareOk(w.lastId));
    await expect(prepared).resolves.toMatchObject({ ok: true, prepared: PIECE });
    expect(workers).toHaveLength(1);
  });

  it("a prepare that never answers is killed at 10 s as import-timeout; the next prepare says the file must be reloaded", async () => {
    const { host, w } = await loaded();
    const prepared = host.prepare("t0");
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    await expect(prepared).resolves.toMatchObject({ ok: false, reason: "import-timeout" });
    expect(w.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    const next = await host.prepare("t1");
    expect(next).toMatchObject({ ok: false });
    expect(next.ok ? "" : next.detail).toMatch(/reloaded/i);
    expect(next.ok ? "" : next.detail).not.toMatch(/live worker/i);
  });

  it("a second prepare waits for the first: it is posted when the first reply arrives, and the first resolves cancelled", async () => {
    const { host, w } = await loaded();
    const first = host.prepare("t0");
    const firstId = w.lastId;
    const second = host.prepare("t1");
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect(w.preparedTracks).toEqual(["t0"]); // the worker is busy: nothing is queued inside it
    w.reply(prepareOk(firstId));
    expect(w.preparedTracks).toEqual(["t0", "t1"]);
    expect(await settledValue(second)).toBeUndefined(); // the first's reply did not resolve the second
    w.reply(prepareOk(w.lastId));
    await expect(second).resolves.toMatchObject({ ok: true });
    expect(w.terminated).toBe(false);
  });

  it("a stale prepare is skipped: of several prepares made while one runs, only the last is posted", async () => {
    const { host, w } = await loaded();
    const first = host.prepare("t0");
    const firstId = w.lastId;
    const second = host.prepare("t1");
    const third = host.prepare("t2");
    await expect(second).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    w.reply(prepareOk(firstId));
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    expect(w.preparedTracks).toEqual(["t0", "t2"]);
    w.reply(prepareOk(w.lastId));
    await expect(third).resolves.toMatchObject({ ok: true });
  });

  it("a request's 10 s clock starts when the worker begins it, not when it was asked for", async () => {
    const { host, w } = await loaded();
    const first = host.prepare("t0");
    const firstId = w.lastId;
    await vi.advanceTimersByTimeAsync(1_000);
    const second = host.prepare("t1");
    await vi.advanceTimersByTimeAsync(8_000); // t = 9 s: the first replies inside its own 10 s
    w.reply(prepareOk(firstId));
    await first;
    await vi.advanceTimersByTimeAsync(9_500); // t = 18.5 s: 18 s after the second was asked for, 9.5 s after it began
    expect(w.terminated).toBe(false);
    expect(await settledValue(second)).toBeUndefined();
    w.reply(prepareOk(w.lastId));
    await expect(second).resolves.toMatchObject({ ok: true });
  });

  it("a prepare that waits behind one that times out fails with the reload message, and the worker is gone", async () => {
    const { host, w } = await loaded();
    const first = host.prepare("t0");
    const second = host.prepare("t1");
    await vi.advanceTimersByTimeAsync(IMPORT_TIMEOUT_MS);
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" }); // already resolved when the second was asked for
    const outcome = await second;
    expect(outcome).toMatchObject({ ok: false });
    expect(outcome.ok ? "" : outcome.detail).toMatch(/reloaded/i);
    expect(w.terminated).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a prepare waiting behind a running one is failed, not left hanging, when the worker dies", async () => {
    const { host, w } = await loaded();
    void host.prepare("t0");
    const second = host.prepare("t1");
    w.onerror?.({ message: "boom" });
    const outcome = await second;
    expect(outcome).toMatchObject({ ok: false });
    expect(w.terminated).toBe(true);
  });

  it("a new prepare cancels the previous one", async () => {
    const { host, w } = await loaded();
    const first = host.prepare("t0");
    const firstId = w.lastId;
    const second = host.prepare("t1");
    await expect(first).resolves.toMatchObject({ ok: false, reason: "cancelled" });
    w.reply(prepareOk(firstId));
    w.reply(prepareOk(w.lastId));
    await expect(second).resolves.toMatchObject({ ok: true });
    expect(w.terminated).toBe(false);
  });

  it("a prepare before any file is loaded says the file must be reloaded", async () => {
    const { host } = rig();
    const outcome = await host.prepare("t0");
    expect(outcome).toMatchObject({ ok: false });
    expect(outcome.ok ? "" : outcome.detail).toMatch(/reloaded/i);
  });
});

describe("import host, replies from the worker are checked", () => {
  const malformedImports: [string, unknown][] = [
    ["not an object", "hello"],
    ["null", null],
    ["no id", { type: "import", ok: true, report: REPORT, ms: 1 }],
    ["ok that is not a boolean", { id: 0, type: "import", ok: "yes", report: REPORT, ms: 1 }],
    ["an unknown type", { id: 0, type: "explode", ok: true, ms: 1 }],
    ["a prepare reply to an import", { id: 0, type: "prepare", ok: true, prepared: PIECE, ms: 1 }],
    ["no report", { id: 0, type: "import", ok: true, ms: 1 }],
    ["tracks that are not an array", { id: 0, type: "import", ok: true, report: { ...REPORT, tracks: "none" }, ms: 1 }],
    ["65 tracks", { id: 0, type: "import", ok: true, report: { ...REPORT, tracks: Array.from({ length: 65 }, () => TRACK) }, ms: 1 }],
    ["a track with a string for its tuning", { id: 0, type: "import", ok: true, report: { ...REPORT, tracks: [{ ...TRACK, tuning: "EADGBE" }] }, ms: 1 }],
    ["a track with no name", { id: 0, type: "import", ok: true, report: { ...REPORT, tracks: [{ ...TRACK, name: 5 }] }, ms: 1 }],
    [
      "1001 issues",
      { id: 0, type: "import", ok: true, report: { ...REPORT, issues: Array.from({ length: 1001 }, () => ({ severity: "info", code: "x", message: "m" })) }, ms: 1 },
    ],
    ["an issue with a number for its message", { id: 0, type: "import", ok: true, report: { ...REPORT, issues: [{ severity: "info", code: "x", message: 5 }] }, ms: 1 }],
    ["a failure with an unknown reason", { id: 0, type: "import", ok: false, reason: "mystery", detail: "d", ms: 1 }],
    ["a failure with no detail", { id: 0, type: "import", ok: false, reason: "corrupt-file", ms: 1 }],
    ["a time that is not finite", { id: 0, type: "import", ok: true, report: REPORT, ms: Number.NaN }],
  ];

  it.each(malformedImports)("an import reply with %s is a worker-died failure and the worker is terminated", async (_name, data) => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    const reply = data !== null && typeof data === "object" && "id" in data ? { ...data, id: w.lastId } : data;
    w.reply(reply);
    const outcome = await settledValue(result);
    expect(outcome).toMatchObject({ ok: false, reason: "too-complex" });
    expect((outcome as ImportOutcome | undefined)?.ok === false ? (outcome as { detail: string }).detail : "").toMatch(/worker died/i);
    expect(w.terminated).toBe(true);
  });

  const malformedPrepares: [string, unknown][] = [
    ["no piece", { id: 0, type: "prepare", ok: true, ms: 1 }],
    ["a piece with no timeline", { id: 0, type: "prepare", ok: true, prepared: { ...PIECE, timeline: undefined }, ms: 1 }],
    ["a timeline whose events are not an array", { id: 0, type: "prepare", ok: true, prepared: { ...PIECE, timeline: { ...PIECE.timeline, events: 3 } }, ms: 1 }],
    ["an instrument with no tuning", { id: 0, type: "prepare", ok: true, prepared: { ...PIECE, timeline: { ...PIECE.timeline, instrument: { capo: 0, frets: 24 } } }, ms: 1 }],
    ["a key with no tonic", { id: 0, type: "prepare", ok: true, prepared: { ...PIECE, key: { mode: "ionian" } }, ms: 1 }],
    ["a failure with the import's reasons", { id: 0, type: "prepare", ok: false, reason: "corrupt-file", detail: "d", ms: 1 }],
    ["an import reply to a prepare", { id: 0, type: "import", ok: true, report: REPORT, ms: 1 }],
  ];

  it.each(malformedPrepares)("a prepare reply with %s is a worker-died failure and the worker is terminated", async (_name, data) => {
    const { host, w } = await loaded();
    const result = host.prepare("t0");
    w.reply({ ...(data as object), id: w.lastId });
    const outcome = await settledValue<PrepareOutcome>(result);
    expect(outcome).toMatchObject({ ok: false, reason: "too-complex" });
    expect(w.terminated).toBe(true);
  });

  it("a junk message from an idle worker marks it dead", async () => {
    const { host, w } = await loaded();
    w.reply({ nonsense: true });
    expect(w.terminated).toBe(true);
    await expect(host.prepare("t0")).resolves.toMatchObject({ ok: false });
  });

  it("a well-formed reply for some other request is ignored", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    w.reply(importOk(w.lastId + 100));
    expect(await settledValue(result)).toBeUndefined();
    expect(w.terminated).toBe(false);
    w.reply(importOk(w.lastId));
    await expect(result).resolves.toMatchObject({ ok: true });
  });

  it("clips long strings and strips control and bidi characters from a failure detail", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    const evil = `evil${RLO}fdp.gp${String.fromCharCode(7)}${"x".repeat(2000)}`;
    w.reply({ id: w.lastId, type: "import", ok: false, reason: "corrupt-file", detail: evil, ms: 1 });
    const outcome = await result;
    const detail = outcome.ok ? "" : outcome.detail;
    expect([...detail].length).toBeLessThanOrEqual(300);
    expect(detail).toContain("evilfdp.gp");
    expect([...detail].some(unsafe)).toBe(false);
  });

  it("clips the names and messages of a report", async () => {
    const { host, workers } = rig();
    const result = host.importFile(bytes(), "a.atex");
    const w = workers[0] as FakeWorker;
    const report = {
      ...REPORT,
      tracks: [{ ...TRACK, name: `${"n".repeat(500)}${RLO}` }],
      issues: [{ severity: "warn", code: "some-code", message: `${"m".repeat(900)}${RLI}`, where: { bar: 3 } }],
    };
    w.reply(importOk(w.lastId, report));
    const outcome = await result;
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect([...(outcome.report.tracks[0]?.name ?? "")].length).toBeLessThanOrEqual(120);
    expect([...(outcome.report.tracks[0]?.name ?? "")].some(unsafe)).toBe(false);
    const issue = outcome.report.issues[0];
    expect([...(issue?.message ?? "")].length).toBeLessThanOrEqual(300);
    expect([...(issue?.message ?? "")].some(unsafe)).toBe(false);
    expect(issue?.where).toEqual({ bar: 3 });
    expect(outcome.report.tracks[0]?.id).toBe("t0");
  });
});
