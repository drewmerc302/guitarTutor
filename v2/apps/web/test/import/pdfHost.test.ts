import { describe, expect, it } from "vitest";
import { createPdfHost, workerFailure, type PdfWorkerLike } from "../../src/import/pdfHost";
import { isPdf } from "../../src/import/pdf";

class FakeWorker implements PdfWorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  terminated = false;
  sent: unknown[] = [];
  postMessage(message: unknown): void {
    this.sent.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(data: unknown): void {
    this.onmessage?.({ data });
  }
}

/** A host with a clock that is moved by hand. */
function rig(options: { throwOnCreate?: boolean } = {}) {
  const workers: FakeWorker[] = [];
  const timers: { fn: () => void; ms: number; live: boolean }[] = [];
  const host = createPdfHost({
    createWorker: () => {
      if (options.throwOnCreate === true) throw new Error("no workers here");
      const w = new FakeWorker();
      workers.push(w);
      return w;
    },
    setTimeout: (fn, ms) => timers.push({ fn, ms, live: true }) - 1,
    clearTimeout: (h) => {
      const t = timers[h as number];
      if (t !== undefined) t.live = false;
    },
  });
  return { host, workers, timers, fire: () => timers.filter((t) => t.live).forEach((t) => t.fn()) };
}

const BYTES = new Uint8Array([37, 80, 68, 70, 45]);
const OK = { ok: true, alphaTex: "x", title: "t", artist: "", report: { reader: "vector", pages: 1, bars: 1, notes: 1, guessedBars: [], rhythmGuessed: false, tempoRead: true, tuningRead: true, skipped: [] } };

const RESULT = { type: "result", result: OK };

describe("the PDF host", () => {
  it("reads in a worker of its own and gives back what the worker says, then lets the worker go", async () => {
    const r = rig();
    const read = r.host.read(BYTES, "Song");
    expect(r.workers).toHaveLength(1);
    expect(r.workers[0]?.sent).toHaveLength(1);
    r.workers[0]?.reply(RESULT);
    expect(await read).toEqual(OK);
    expect(r.workers[0]?.terminated).toBe(true);
  });

  it("stops the work when the time is up: the worker is terminated and the read is a timeout", async () => {
    const r = rig();
    const read = r.host.read(BYTES, "Song");
    expect(r.timers[0]?.ms).toBe(30_000);
    r.fire();
    expect(await read).toMatchObject({ ok: false, kind: "timeout" });
    expect(r.workers[0]?.terminated).toBe(true);
    // A late answer from the dead worker is ignored.
    r.workers[0]?.reply(RESULT);
  });

  it("stops the work on cancel", async () => {
    const r = rig();
    const read = r.host.read(BYTES, "Song");
    r.host.cancel();
    expect(await read).toMatchObject({ ok: false, kind: "cancelled" });
    expect(r.workers[0]?.terminated).toBe(true);
  });

  it("a second read cancels the first: reads never pile up", async () => {
    const r = rig();
    const first = r.host.read(BYTES, "One");
    const second = r.host.read(BYTES, "Two");
    expect(await first).toMatchObject({ ok: false, kind: "cancelled" });
    expect(r.workers.map((w) => w.terminated)).toEqual([true, false]);
    r.workers[1]?.reply(RESULT);
    expect(await second).toEqual(OK);
  });

  it("says plainly that the reader could not start, and does not read on the page instead", async () => {
    const r = rig({ throwOnCreate: true });
    const result = await r.host.read(BYTES, "Song");
    expect(result).toMatchObject({ ok: false, kind: "no-worker" });
    expect(result.ok ? "" : result.message).toMatch(/could not start/i);
    expect(result.ok ? "" : result.message).not.toMatch(/connection/i);
  });

  it("a worker that dies or sends nonsense is a failed read, not a crash, and says nothing of the network", async () => {
    const dies = rig();
    const a = dies.host.read(BYTES, "Song");
    dies.workers[0]?.reply({ type: "ready" });
    dies.workers[0]?.onerror?.({});
    expect(await a).toMatchObject({ ok: false, kind: "unreadable" });
    expect(dies.workers[0]?.terminated).toBe(true);
    const odd = rig();
    const b = odd.host.read(BYTES, "Song");
    odd.workers[0]?.reply({ type: "result", result: { nonsense: true } });
    const result = await b;
    expect(result).toMatchObject({ ok: false, kind: "unreadable" });
    expect(result.ok ? "" : result.message).not.toMatch(/connection/i);
  });
});

describe("a reader that never loads", () => {
  it("is the one failure that mentions the connection: its code did not arrive", async () => {
    const r = rig();
    const read = r.host.read(BYTES, "Song");
    r.workers[0]?.onerror?.({});
    const result = await read;
    expect(result).toMatchObject({ ok: false, kind: "unavailable" });
    expect(result.ok ? "" : result.message).toMatch(/connection/i);
  });
});

describe("telling a PDF", () => {
  const pdf = (head: string): Uint8Array => new TextEncoder().encode(`${head}1.7\nrest`);

  it("by %PDF- at the very start", () => {
    expect(isPdf(pdf("%PDF-"), "tab.bin")).toBe(true);
  });

  it("not by %PDF- found later in the file, unless the name ends in .pdf", () => {
    const late = new TextEncoder().encode(`${"x".repeat(200)}%PDF-1.7`);
    expect(isPdf(late, "tab.gp5")).toBe(false);
    expect(isPdf(late, "tab.PDF")).toBe(true);
  });

  it("allows a few bytes before the mark (the first 8), and more only for a name ending in .pdf", () => {
    expect(isPdf(new Uint8Array([0xef, 0xbb, 0xbf, ...pdf("%PDF-")]), "a.gp5")).toBe(true);
    const later = new Uint8Array([...new Array<number>(20).fill(1), ...pdf("%PDF-")]);
    expect(isPdf(later, "a.gp5")).toBe(false);
    expect(isPdf(later, "a.pdf")).toBe(true);
  });
});

describe("a success the worker sends", () => {
  const send = async (result: unknown) => {
    const r = rig();
    const read = r.host.read(BYTES, "Song");
    r.workers[0]?.reply({ type: "result", result });
    return read;
  };
  const good = (over: Record<string, unknown> = {}, report: Record<string, unknown> = {}) => ({ ...OK, ...over, report: { ...OK.report, ...report } });

  it("is checked all through: the lists are lists, the counts are numbers, the reader is a known one", async () => {
    expect(await send(good())).toMatchObject({ ok: true });
    for (const bad of [{ guessedBars: "1" }, { skipped: [1] }, { guessedBars: ["a"] }, { bars: Number.NaN }, { pages: "1" }, { notes: Infinity }, { reader: "magic" }, { rhythmGuessed: 1 }]) {
      expect(await send(good({}, bad))).toMatchObject({ ok: false, kind: "unreadable" });
    }
  });

  it("keeps the alphaTex under a cap, and clips the title and the artist", async () => {
    expect(await send(good({ alphaTex: "x".repeat(5_000_000) }))).toMatchObject({ ok: false, kind: "unreadable" });
    const clipped = await send(good({ title: "t".repeat(5000), artist: "a".repeat(5000) }));
    if (!("alphaTex" in clipped)) throw new Error("refused");
    expect(clipped.title.length).toBeLessThanOrEqual(300);
    expect(clipped.artist.length).toBeLessThanOrEqual(300);
  });
});

describe("what a failed worker is called", () => {
  it("is the network before pdf.js's worker has started, and the reader stopping after", () => {
    const before = workerFailure(false);
    const after = workerFailure(true);
    expect(before).toMatchObject({ ok: false, kind: "unavailable" });
    expect(before.ok ? "" : before.message).toMatch(/connection/i);
    expect(after).toMatchObject({ ok: false, kind: "unreadable" });
    expect(after.ok ? "" : after.message).not.toMatch(/connection|could not start/i);
  });
});
