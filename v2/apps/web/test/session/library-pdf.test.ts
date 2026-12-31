import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { PdfRead } from "../../src/import/pdf";
import { BLUES, must, sessionRig, textFile } from "./rig";

const tex = (name: string): string => readFileSync(new URL(`../../../../fixtures/${name}/source.atex`, import.meta.url), "utf8");

/** What the reader says for a PDF that reads well. */
const clean = (alphaTex: string, over: Partial<Extract<PdfRead, { alphaTex: string }>["report"]> = {}): PdfRead => ({
  ok: true,
  alphaTex,
  title: "Minor blues in B",
  artist: "",
  report: { reader: "vector", pages: 1, bars: 12, notes: 90, guessedBars: [], rhythmGuessed: false, tempoRead: true, tuningRead: true, skipped: [], ...over },
});

const PDF_BYTES = new TextEncoder().encode("%PDF-1.7\n% stands in for a PDF: the reader is faked\n");
const file = (name = "My blues.pdf") => textFile(name, PDF_BYTES);

describe("library: a PDF", () => {
  it("is read into a song reported as a PDF, with the reader's doubts as issues, and nothing is added until it is accepted", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve(clean(tex(BLUES), { guessedBars: [3, 4], tuningRead: false })) });
    must(await r.session.library.commands.importFile(file()));
    const { importing, total } = r.session.library.getState();
    expect(total).toBe(0);
    expect(importing).toMatchObject({ fileName: "My blues.pdf", canAccept: true, vm: { status: "done", report: { format: "pdf" } } });
    const issues = importing.vm.report?.issues ?? [];
    const bars = issues.filter((i) => i.message.startsWith("PDF: The rhythm of this bar")).map((i) => i.where?.bar);
    expect(bars).toEqual([2, 3]);
    expect(issues.some((i) => /tuning/.test(i.message))).toBe(true);
    expect(issues.every((i) => i.severity !== "error")).toBe(true);
  });

  it("is never called reliable: a reading of a drawing is at best mostly right", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve(clean(tex(BLUES))) });
    must(await r.session.library.commands.importFile(file()));
    const track = r.session.library.getState().importing.vm.report?.tracks[0];
    expect(Math.max(track?.confidence.sequence ?? 1, track?.confidence.timing ?? 1, track?.confidence.articulation ?? 1)).toBeLessThan(0.9);
  });

  it("is added with its own bytes, listed as a PDF, and opens in Play", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve(clean(tex(BLUES))) });
    must(await r.session.library.commands.importFile(file()));
    const added = await r.session.library.commands.acceptImport("open");
    must(added);
    expect(r.session.library.getState().rows).toMatchObject([{ kind: "song", source: expect.stringMatching(/PDF/) as unknown }]);
    expect(r.session.play.getState().status).toBe("ready");
    expect(await r.storage.loadFile(added.id ?? "")).toEqual(PDF_BYTES);
  });

  it("reads the PDF again for a track that was not saved, the same way", async () => {
    let reads = 0;
    const r = await sessionRig({
      readPdf: () => {
        reads++;
        return Promise.resolve(clean(tex(BLUES)));
      },
    });
    must(await r.session.library.commands.importFile(file()));
    const added = await r.session.library.commands.acceptImport();
    must(added);
    const before = reads;
    // A new session has no worker holding the file: the stored PDF goes through the reader again.
    const again = await sessionRig({ storage: r.storage, readPdf: () => Promise.resolve(clean(tex(BLUES))) });
    must(await again.session.library.commands.openItem(added.id ?? ""));
    expect(again.session.play.getState().status).toBe("ready");
    expect(before).toBe(1);
  });

  it("lowers the timing it trusts when the rhythm is a guess, and marks the song in the list as one without a sound", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve(clean(tex(BLUES), { reader: "text", rhythmGuessed: true, guessedBars: [1, 2, 3] })) });
    must(await r.session.library.commands.importFile(file()));
    const report = r.session.library.getState().importing.vm.report;
    expect(report?.confidence.timing).toBeLessThan(0.5);
    // The panel shows the chosen track's own confidence.
    expect(report?.tracks[0]?.confidence.timing).toBeLessThan(0.5);
    expect(report?.issues.some((i) => /no rhythm/.test(i.message) && i.severity === "warn")).toBe(true);
    must(await r.session.library.commands.acceptImport());
    expect(r.session.library.getState().rows[0]?.silent).toBe(true);
  });

  it("says in the reader's words why a PDF was refused, and adds nothing", async () => {
    const message = "This PDF is a scan. GuitarTutor cannot read scanned tabs.";
    const r = await sessionRig({ readPdf: () => Promise.resolve({ ok: false, kind: "scan", message }) });
    expect(await r.session.library.commands.importFile(file("scan.pdf"))).toMatchObject({ ok: false, message });
    const { importing, total } = r.session.library.getState();
    // The panel tells the reader's sentence from the code's by this mark.
    expect(importing.vm).toMatchObject({ status: "failed", message: `PDF: ${message}` });
    expect(importing.canAccept).toBe(false);
    expect(total).toBe(0);
  });

  it("is told apart by its first bytes, not its name", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve(clean(tex(BLUES))) });
    must(await r.session.library.commands.importFile(textFile("tab.bin", PDF_BYTES)));
    expect(r.session.library.getState().importing.vm.report?.format).toBe("pdf");
  });

  it("a file that is not a PDF never reaches the reader", async () => {
    const r = await sessionRig({
      readPdf: () => {
        throw new Error("the reader must not be called");
      },
    });
    must(await r.session.library.commands.importFile(textFile("song.atex", tex(BLUES))));
    expect(r.session.library.getState().importing.vm.report?.format).toBe("alphatex");
  });

  it("cancels the read in progress when the import is canceled or another file replaces it", async () => {
    let canceled = 0;
    const releases: ((read: PdfRead) => void)[] = [];
    let begun: () => void = () => undefined;
    const reading = (): Promise<void> => new Promise<void>((resolve) => (begun = resolve));
    const r = await sessionRig({
      cancelPdf: () => void canceled++,
      readPdf: () =>
        new Promise<PdfRead>((resolve) => {
          releases.push(resolve);
          begun();
        }),
    });
    const started = reading();
    const first = r.session.library.commands.importFile(file());
    await started;
    r.session.library.commands.cancelImport();
    expect(canceled).toBe(1);
    releases[0]?.({ ok: false, kind: "cancelled", message: "stopped" });
    await first;
    // A second file while the first reads: the first read is canceled before the second starts.
    const started2 = reading();
    const slow = r.session.library.commands.importFile(file());
    await started2;
    const started3 = reading();
    const second = r.session.library.commands.importFile(file());
    expect(canceled).toBe(2);
    // What the host does on the second read: the first ends as canceled.
    releases[1]?.({ ok: false, kind: "cancelled", message: "stopped" });
    await started3;
    releases[2]?.(clean(tex(BLUES)));
    await Promise.all([slow, second]);
  });

  it("takes a read that ran out of time as a timeout, in words", async () => {
    const r = await sessionRig({ readPdf: () => Promise.resolve({ ok: false, kind: "timeout", message: "Reading this PDF took too long." }) });
    expect(await r.session.library.commands.importFile(file())).toMatchObject({ ok: false, message: "Reading this PDF took too long." });
    expect(r.session.library.getState().importing.vm).toMatchObject({ status: "failed", failure: "import-timeout" });
  });
});
