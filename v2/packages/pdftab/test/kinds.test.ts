import { PDFDocument, StandardFonts } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { barsOf, makePdf } from "./makePdf";
import { essence, fixtureScore, importTex, read } from "./helpers";

/** A 1x1 PNG: enough to put a picture on a page. */
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

async function pdfOf(draw: (page: ReturnType<PDFDocument["addPage"]>, doc: PDFDocument) => Promise<void> | void): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  await draw(doc.addPage([595, 842]), doc);
  return doc.save();
}

const TAB = [
  "e|-------------------------|",
  "B|-----------------------0-|",
  "G|-------2h4-----2-------0-|",
  "D|---0-4-------4-4-----2---|",
  "A|-2-----------------0-----|",
  "E|-------------------------|",
];

async function typedTab(lines: string[][], heading = ["Blues Lick", "by Nobody"]): Promise<Uint8Array> {
  return pdfOf(async (page, doc) => {
    const font = await doc.embedFont(StandardFonts.Courier);
    let y = 780;
    for (const h of heading) {
      page.drawText(h, { x: 50, y, size: 12, font });
      y -= 18;
    }
    for (const system of lines) {
      y -= 12;
      for (const line of system) {
        page.drawText(line, { x: 50, y, size: 9, font });
        y -= 11;
      }
    }
  });
}

describe("a PDF with a typed (ASCII) tab", () => {
  it("is read with its rhythm marked as a guess, and the file's name stands in for a title", async () => {
    const result = await read(await typedTab([TAB], []), "Blues Lick");
    if (!result.ok) throw new Error(result.message);
    expect(result.report.reader).toBe("text");
    expect(result.report.rhythmGuessed).toBe(true);
    expect(result.report.guessedBars).toEqual([1]);
    expect(result.title).toBe("Blues Lick");
    const track = essence(importTex(result.alphaTex).score);
    const notes = track.flatMap((b) => b.notes.map((n) => `${String(n.string)}/${String(n.fret)}`)).sort();
    const expected = ["2/0", "3/0", "3/2", "3/2", "3/4", "4/0", "4/2", "4/4", "4/4", "4/4", "5/0", "5/2"];
    expect(notes).toEqual(expected);
  });

  it("keeps the hammer-on it can see", async () => {
    const result = await read(await typedTab([TAB]), "x");
    if (!result.ok) throw new Error(result.message);
    const links = essence(importTex(result.alphaTex).score).flatMap((b) => b.notes.map((n) => n.link));
    expect(links).toContain("hammer");
  });
});

describe("a PDF that cannot be read", () => {
  it("a page of pictures with some text is refused, saying it is pictures", async () => {
    const bytes = await pdfOf(async (page, doc) => {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      page.drawText("Tab printed from a web page, with its menu and footer text around it", { x: 20, y: 800, size: 8, font });
      page.drawImage(await doc.embedPng(PNG), { x: 40, y: 300, width: 500, height: 300 });
    });
    const result = await read(bytes);
    expect(result).toMatchObject({ ok: false, kind: "pictures" });
    expect(result.ok ? "" : result.message).toMatch(/pictures of a tab/);
  });

  it("a page that is only a picture is refused as a scan", async () => {
    const bytes = await pdfOf(async (page, doc) => {
      page.drawImage(await doc.embedPng(PNG), { x: 0, y: 0, width: 595, height: 842 });
    });
    const result = await read(bytes);
    expect(result).toMatchObject({ ok: false, kind: "scan", message: "This PDF is a scan. GuitarTutor cannot read scanned tabs." });
  });

  it("text with no tab in it is refused as having no tab", async () => {
    const bytes = await pdfOf(async (page, doc) => {
      const font = await doc.embedFont(StandardFonts.Helvetica);
      page.drawText("Chords for a song: Am  F  C  G. Strum down, down, up.", { x: 40, y: 700, size: 10, font });
    });
    expect(await read(bytes)).toMatchObject({ ok: false, kind: "no-tab" });
  });

  it("bytes that are not a PDF come back as a failure, not an exception", async () => {
    expect(await read(new TextEncoder().encode("%PDF-1.7 this is not a document"))).toMatchObject({ ok: false, kind: "unreadable" });
  });
});

describe("a bar whose rhythm does not add up", () => {
  it("is named in the report, and its notes still come out in order inside the bar", async () => {
    const bars = barsOf(fixtureScore("blues-12bar-bm").score);
    // The second bar's first note is drawn as a half note: the bar now holds too much.
    const second = bars[1]?.beats[0];
    if (second === undefined) throw new Error("fixture changed");
    second.base = 2;
    const result = await read(await makePdf(bars));
    if (!result.ok) throw new Error(result.message);
    expect(result.report.guessedBars).toEqual([2]);
    expect(result.report.rhythmGuessed).toBe(false);
    const rebuilt = essence(importTex(result.alphaTex).score);
    const original = essence(fixtureScore("blues-12bar-bm").score);
    const frets = (e: typeof rebuilt, bar: number): number[] => e.filter((b) => b.bar === bar).flatMap((b) => b.notes.map((n) => n.fret));
    expect(frets(rebuilt, 1)).toEqual(frets(original, 1));
    expect(rebuilt.filter((b) => b.bar === 1).every((b, i, all) => i === 0 || b.tick > (all[i - 1]?.tick ?? 0))).toBe(true);
  });
});

describe("the heading", () => {
  it("prints a title drawn twice (to look bold) once", async () => {
    const bars = barsOf(fixtureScore("hammer-pull").score);
    const bytes = await makePdf(bars, { title: "Slow RiverSlow River", artist: "Someone" });
    const result = await read(bytes);
    if (!result.ok) throw new Error(result.message);
    expect(result.title).toBe("Slow River");
  });

  it("does not take the tuning of a string for the title", async () => {
    const bars = barsOf(fixtureScore("hammer-pull").score);
    const result = await read(await makePdf(bars, { title: "x = D", artist: "" }), "Slow River");
    if (!result.ok) throw new Error(result.message);
    expect(result.title).toBe("Slow River");
  });

  it("makes a title safe for alphaTex", async () => {
    const bars = barsOf(fixtureScore("hammer-pull").score);
    const result = await read(await makePdf(bars, { title: 'Say "hi" \\ there' }));
    if (!result.ok) throw new Error(result.message);
    expect(importTex(result.alphaTex).score.title).toBe("Say hi there");
  });
});
