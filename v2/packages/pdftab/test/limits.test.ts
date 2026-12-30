import { describe, expect, it } from "vitest";
import { readPdfTab, type PdfJsModule, type PdfJsPage } from "../src/index";
import { convertPages } from "../src/convert";
import { Budget, Refusal } from "../src/limits";
import { readPages } from "../src/pdfjs";
import { readText } from "../src/ascii";
import { makeGlyph, type Glyph } from "../src/page";
import { barsOf, makeHugeImagePdf, makePdf, type DrawBar } from "./makePdf";
import { documentOptions, essence, fixtureScore, importTex, pdfOfFixture, pdfjs, read } from "./helpers";

/** A page that says it has `ops` operators, none of which the reader knows. */
function page(ops: number, textItems = 0): PdfJsPage {
  return {
    getViewport: () => ({ transform: [1, 0, 0, -1, 0, 842], width: 595, height: 842 }),
    getTextContent: () => Promise.resolve({ items: Array.from({ length: textItems }, () => ({ str: "x" })) }),
    getOperatorList: () => Promise.resolve({ fnArray: new Uint8Array(ops), argsArray: new Array<unknown>(ops) }),
    commonObjs: { get: () => undefined },
  };
}

interface Spy {
  module: PdfJsModule;
  sources: Record<string, unknown>[];
  destroyed: number;
  pagesAsked: number[];
}

function fake(pages: PdfJsPage[] | "fails"): Spy {
  const spy: Spy = { module: undefined as unknown as PdfJsModule, sources: [], destroyed: 0, pagesAsked: [] };
  spy.module = {
    OPS: {},
    getDocument(source) {
      spy.sources.push(source);
      return {
        promise:
          pages === "fails"
            ? Promise.reject(new Error("bad file"))
            : Promise.resolve({
                numPages: pages.length,
                getPage: (n: number) => {
                  spy.pagesAsked.push(n);
                  return Promise.resolve(pages[n - 1] as PdfJsPage);
                },
              }),
        destroy: () => {
          spy.destroyed++;
          return Promise.resolve();
        },
      };
    },
  };
  return spy;
}

const BYTES = new Uint8Array([37, 80, 68, 70]);

describe("what a hostile PDF may cost", () => {
  it("is refused when one page holds more operators than a tab page can", async () => {
    const spy = fake([page(5000)]);
    const result = await readPdfTab(BYTES, spy.module, { limits: { opsPerPage: 1000 } });
    expect(result).toMatchObject({ ok: false, kind: "heavy" });
    expect(spy.destroyed).toBe(1);
  });

  it("is refused when the pages together hold too many, and the rest is not read", async () => {
    const spy = fake([page(1000), page(1000), page(1000)]);
    const result = await readPdfTab(BYTES, spy.module, { limits: { ops: 1500 } });
    expect(result).toMatchObject({ ok: false, kind: "heavy" });
    expect(spy.pagesAsked).toEqual([1, 2]);
  });

  it("is refused when a page has more text items than a tab page can", async () => {
    const result = await readPdfTab(BYTES, fake([page(10, 5000)]).module, { limits: { glyphs: 1000 } });
    expect(result).toMatchObject({ ok: false, kind: "heavy" });
  });

  it("is refused when it runs out of time, checked inside the loop over the operators", async () => {
    let calls = 0;
    const clock = (): number => ++calls;
    const spy = fake([page(200_000), page(10)]);
    const result = await readPdfTab(BYTES, spy.module, { now: clock, timeLimitMs: 50 });
    expect(result).toMatchObject({ ok: false, kind: "timeout" });
    // The clock stopped the work soon after the limit, not after 200,000 operators.
    expect(calls).toBeLessThan(500);
    expect(spy.pagesAsked).toEqual([1]);
    expect(spy.destroyed).toBe(1);
  });

  it("is refused with more glyphs, path points, systems or bars than a tab can hold, from a real tab", async () => {
    const bytes = await makePdf(barsOf(fixtureScore("blues-12bar-bm").score));
    expect(await read(bytes)).toMatchObject({ ok: true });
    const lim = async (limits: Record<string, number>): ReturnType<typeof readPdfTab> => readPdfTab(bytes, await pdfjs(), { limits, documentOptions: documentOptions() });
    expect(await lim({ glyphs: 20 })).toMatchObject({ ok: false, kind: "heavy" });
    expect(await lim({ points: 20 })).toMatchObject({ ok: false, kind: "heavy" });
    expect(await lim({ bars: 3 })).toMatchObject({ ok: false, kind: "too-big" });
    expect(await lim({ systems: 1 })).toMatchObject({ ok: false, kind: "heavy" });
  });

  it("destroys the loading task when the file does not open, and when it reads", async () => {
    const broken = fake("fails");
    expect(await readPdfTab(BYTES, broken.module)).toMatchObject({ ok: false, kind: "unreadable" });
    expect(broken.destroyed).toBe(1);
    const fine = fake([page(10)]);
    await readPdfTab(BYTES, fine.module);
    expect(fine.destroyed).toBe(1);
  });

  it("never lets pdf.js decode a huge image", async () => {
    const spy = fake([page(10)]);
    await readPdfTab(BYTES, spy.module);
    const source = spy.sources[0];
    expect(source?.maxImageSize).toBeGreaterThan(0);
    expect(source?.maxImageSize).toBeLessThanOrEqual(16_777_216);
    expect(source?.canvasMaxAreaInBytes).toBeGreaterThan(0);
    // pdf.js leaves a font's real name out without this, and the reader tells a music font by its name.
    expect(source?.fontExtraProperties).toBe(true);
    expect(source?.isEvalSupported).toBe(false);
    expect(source?.useWasm).toBe(false);
  });
});

describe("a picture too big to decode", () => {
  it("is dropped without being decoded, and a PDF of nothing else is refused as a scan, quickly", async () => {
    const started = Date.now();
    const result = await read(await makeHugeImagePdf());
    expect(result).toMatchObject({ ok: false });
    expect(Date.now() - started).toBeLessThan(5000);
  });
});

describe("a fret number", () => {
  it("above 30 is not a fret: such a note is left out and the rest still reads", async () => {
    const note = (string: number, fret: number, tick: number) => ({
      tick,
      duration: 960,
      rest: false,
      base: 4,
      dots: 0,
      tuplet: false,
      notes: [{ string, fret, dead: false, vibrato: false, palmMute: false, letRing: false }],
    });
    const bar: DrawBar = { length: 3840, beats: [note(2, 5, 0), note(3, 31, 960), note(4, 99, 1920), note(5, 30, 2880)] };
    const result = await read(await makePdf([bar]));
    if (!result.ok) throw new Error(result.message);
    const frets = essence(importTex(result.alphaTex).score).flatMap((b) => b.notes.map((n) => n.fret));
    expect(frets).toEqual([5, 30]);
  });
});

describe("the font name", () => {
  it("is needed: without fontExtraProperties the music font is not told, and the rhythm is guessed", async () => {
    const bytes = await pdfOfFixture("eighth-triplets");
    const withName = await read(bytes);
    if (!withName.ok) throw new Error(withName.message);
    expect(withName.report.guessedBars).toEqual([]);
    const without = await readPdfTab(bytes, await pdfjs(), { documentOptions: { ...documentOptions(), fontExtraProperties: false } });
    if (!without.ok) throw new Error(without.message);
    expect(without.report.guessedBars.length).toBeGreaterThan(0);
  });
});

describe("text length", () => {
  it("is capped over all the text items of a page, not only their number", async () => {
    const long = { str: "x".repeat(5000) };
    const wide: PdfJsPage = { ...page(10), getTextContent: () => Promise.resolve({ items: [long, long, long] }) };
    const result = await readPdfTab(BYTES, fake([wide]).module, { limits: { textChars: 10_000 } });
    expect(result).toMatchObject({ ok: false, kind: "heavy" });
  });
});

describe("the clock inside the glyph and column loops", () => {
  it("stops a vector read that runs out of time while it sorts glyphs", async () => {
    const bytes = await makePdf(barsOf(fixtureScore("blues-12bar-bm").score));
    const { pages } = await readPages(await pdfjs(), bytes, documentOptions());
    let calls = 0;
    const budget = new Budget({}, () => ++calls, 2);
    expect(() => convertPages(pages, { budget })).toThrow(Refusal);
  });

  it("stops a typed-tab read that runs out of time while it walks the columns", () => {
    const line = (name: string, r: number): Glyph[] => [...`${name}|${"-5-".repeat(300)}|`].map((c, i) => makeGlyph(c, "Mono", 1, i, r * 1.2, i + 1, r * 1.2 + 1, r));
    const chars = ["e", "B", "G", "D", "A", "E"].flatMap(line);
    let calls = 0;
    const budget = new Budget({}, () => ++calls, 3);
    expect(() => readText([{ number: 1, width: 1000, height: 100, chars, drawn: { hs: [], vs: [], beams: [], curves: [], diag: [] }, images: 0, text: "" }], budget)).toThrow(Refusal);
  });
});
