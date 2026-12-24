import { importScore } from "@gt/importers";
import { describe, expect, it, vi } from "vitest";
import type { PdfRead } from "../../src/import/pdf";
import { createImportHost, type ImportHost, type WorkerLike } from "../../src/session/host/importHost";
import { preparePiece } from "../../src/session/piece";
import { createReader } from "../../src/session/reader";
import { createMemoryStorage } from "../../src/session/storage/memory";
import { BLUES, fixtureFile, importFixture, must, sessionRig } from "./rig";

type Asked = { id: number; type: "import"; bytes: Uint8Array; filename: string } | { id: number; type: "prepare"; trackId: string };

/** The real import host over workers in process, whose replies can be held back and let through, as a slow file's would be. */
function gate() {
  const held: (() => void)[] = [];
  let holding = false;
  let live = 0;
  const createWorker = (): WorkerLike => {
    live++;
    let score: Parameters<typeof preparePiece>[0] | undefined;
    let dead = false;
    const worker: WorkerLike = {
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      terminate() {
        if (!dead) live--;
        dead = true;
      },
      postMessage(message) {
        const q = message as Asked;
        const answer = (): void => {
          if (dead) return;
          if (q.type === "import") {
            const r = importScore(q.bytes, { filename: q.filename });
            if (!r.ok) throw new Error(r.reason);
            score = r.value.score;
            worker.onmessage?.({ data: { id: q.id, type: "import", ok: true, report: r.value.report, title: score.title, ms: 1 } });
          } else {
            const r = score === undefined ? undefined : preparePiece(score, q.trackId);
            if (r?.ok !== true) throw new Error("not prepared");
            worker.onmessage?.({ data: { id: q.id, type: "prepare", ok: true, prepared: r.value, ms: 1 } });
          }
        };
        if (holding) held.push(answer);
        else queueMicrotask(answer);
      },
    };
    return worker;
  };
  return {
    host: (): ImportHost => createImportHost({ createWorker }),
    hold: (): void => void (holding = true),
    /** Waits until this many requests are held. */
    reached: (n: number): Promise<void> => vi.waitFor(() => expect(held.length).toBe(n)),
    release(): void {
      holding = false;
      for (const answer of held.splice(0)) answer();
    },
    /** Workers made and not terminated. */
    live: (): number => live,
  };
}

/** A session with one song that has to be read from its file again, as after an update that changed the prepared form. */
async function withSong() {
  const g = gate();
  const storage = createMemoryStorage();
  const r = await sessionRig({ storage, importHost: g.host });
  const id = await importFixture(r, BLUES);
  storage.loadPiece = () => Promise.resolve(undefined);
  return { r, id, g, library: r.session.library.commands };
}

describe("importing a file and opening a song at once", () => {
  it("both go through when the open starts while the file is read", async () => {
    const { r, id, g, library } = await withSong();
    g.hold();
    const importing = library.importFile(fixtureFile(BLUES, "second.atex"));
    await g.reached(1);
    const opening = library.openItem(id);
    await g.reached(2);
    g.release();
    expect(await importing).toEqual({ ok: true });
    expect(await opening).toEqual({ ok: true });
    expect(r.session.library.getState().importing.vm.status).toBe("done");
  });

  it("both go through when the file is chosen while the song opens", async () => {
    const { r, id, g, library } = await withSong();
    g.hold();
    const opening = library.openItem(id);
    await g.reached(1);
    const importing = library.importFile(fixtureFile(BLUES, "second.atex"));
    await g.reached(2);
    g.release();
    expect(await opening).toEqual({ ok: true });
    expect(await importing).toEqual({ ok: true });
    expect(r.session.play.getState().status).toBe("ready");
  });

  it("canceling the import leaves the song that is opening alone", async () => {
    const { r, id, g, library } = await withSong();
    must(await library.importFile(fixtureFile(BLUES, "second.atex")));
    g.hold();
    const opening = library.openItem(id);
    await g.reached(1);
    library.cancelImport();
    g.release();
    expect(await opening).toEqual({ ok: true });
    expect(r.session.play.getState().status).toBe("ready");
  });
});

describe("one reader", () => {
  it("sends nothing to the import worker for a PDF that another file has replaced", async () => {
    let finish: (read: PdfRead) => void = () => undefined;
    const sent: string[] = [];
    const reader = createReader(
      {
        score: {
          importFile: (_, name) => {
            sent.push(name);
            return Promise.resolve({ ok: false, reason: "corrupt-file", detail: "", ms: 0 });
          },
          prepare: () => Promise.resolve({ ok: false, reason: "reload-needed", detail: "", ms: 0 }),
          cancel: () => undefined,
          dispose: () => undefined,
        },
        pdf: { read: () => new Promise<PdfRead>((resolve) => (finish = resolve)), cancel: () => undefined },
      },
      () => 0,
    );
    const first = reader.read(new TextEncoder().encode("%PDF-1.7\n"), "first.pdf");
    await reader.read(new TextEncoder().encode("x"), "second.atex");
    // A reader that answers late although it was told to stop.
    finish({ ok: true, alphaTex: "", title: "", artist: "", report: { reader: "vector", pages: 1, bars: 1, notes: 1, guessedBars: [], rhythmGuessed: false, tempoRead: true, tuningRead: true, skipped: [] } });
    expect(await first).toMatchObject({ ok: false, reason: "cancelled" });
    expect(sent).toEqual(["second.atex"]);
  });
});

describe("the workers", () => {
  it("none stays alive for the demo piece", async () => {
    const g = gate();
    const r = await sessionRig({ demo: true, importHost: g.host });
    expect(r.session.library.getState().demo.here).toBe(true);
    expect(g.live()).toBe(0);
  });

  it("asked for twice at once, the demo piece comes back once", async () => {
    const r = await sessionRig({ demo: true });
    const { library } = r.session;
    must(await library.commands.deleteItem(library.getState().demo.id));
    const both = await Promise.all([library.commands.bringBackDemo(), library.commands.bringBackDemo()]);
    expect(both).toEqual([{ ok: true }, { ok: true }]);
    expect(library.getState().total).toBe(1);
  });

  it("all end with the session", async () => {
    const { r, id, g, library } = await withSong();
    g.hold();
    const opening = library.openItem(id);
    await g.reached(1);
    const importing = library.importFile(fixtureFile(BLUES, "second.atex"));
    await g.reached(2);
    r.session.dispose();
    expect(g.live()).toBe(0);
    await Promise.all([opening, importing]);
  });
});
