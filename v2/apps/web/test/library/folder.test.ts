import { describe, expect, it } from "vitest";
import { choicesOf, countsOf, firstChoice, foldersIn, foundWords, hashLikelyRepeats, kindOf, planOf, scanEntries, type Seen } from "../../src/screens/library/folder";
import { hashBytes } from "../../src/session/hash";
import { entry, GP_DROP_D, GP_HAMMER, gp5Head, PDF_BLANK } from "./support/files";

const known = (...contents: (string | Uint8Array)[]): Set<string> => new Set(contents.map((c) => hashBytes(typeof c === "string" ? new TextEncoder().encode(c) : c)));

/** Adding a folder (UX-13c): what is found, told by the first bytes of each file. */
describe("kindOf", () => {
  const head = (s: string): Uint8Array => new TextEncoder().encode(s);

  it("tells Guitar Pro 3 to 5, Guitar Pro 6 and a Guitar Pro 7 zip by their first bytes", () => {
    expect(kindOf(gp5Head(), "a.gp5")).toBe("guitarpro");
    expect(kindOf(head("\u0018FICHIER GUITAR PRO v4.06"), "a.gp4")).toBe("guitarpro");
    expect(kindOf(head("\u0018FICHIER GUITAR PRO v3.00"), "a.gp3")).toBe("guitarpro");
    expect(kindOf(head("BCFZ...."), "a.gpx")).toBe("guitarpro");
    expect(kindOf(head("BCFS...."), "a.gpx")).toBe("guitarpro");
    expect(kindOf(GP_HAMMER.subarray(0, 1100), "a.gp")).toBe("guitarpro");
  });

  it("tells a PDF by %PDF-, not by its name", () => {
    expect(kindOf(head(PDF_BLANK), "a.pdf")).toBe("pdf");
    expect(kindOf(head(PDF_BLANK), "no-extension")).toBe("pdf");
    expect(kindOf(head(`\n${PDF_BLANK}`), "a.pdf")).toBe("pdf");
    expect(kindOf(head("hello, not a pdf"), "a.pdf")).toBeNull();
  });

  it("leaves out anything else, by its bytes, whatever it is named", () => {
    expect(kindOf(head("just some words"), "notes.txt")).toBeNull();
    expect(kindOf(head("just some words"), "song.gp5")).toBeNull();
    expect(kindOf(head("\\title \"x\""), "x.atex")).toBeNull();
    expect(kindOf(head("<?xml version=\"1.0\"?><score-partwise/>"), "x.xml")).toBeNull();
    expect(kindOf(head("PK\u0003\u0004...."), "lesson.docx")).toBeNull();
    expect(kindOf(head("PK\u0003\u0004...."), "lesson.mxl")).toBeNull();
    expect(kindOf(new Uint8Array(), "empty.gp5")).toBeNull();
  });
});

describe("foldersIn", () => {
  it("counts every folder the files are in, subfolders included, each once", () => {
    expect(foldersIn(["Lessons/a.gp5", "Lessons/b.gp5", "Lessons/Blues/c.gp5", "Lessons/Blues/Slow/d.gp5"])).toBe(3);
    expect(foldersIn(["a.gp5"])).toBe(0);
    expect(foldersIn([])).toBe(0);
  });
});

describe("scanEntries", () => {
  it("reads only the first bytes of each file, never the whole of it", async () => {
    const files = [entry("Lessons/a.gp5", gp5Head("x".repeat(100_000))), entry("Lessons/b.pdf", `${PDF_BLANK}${"y".repeat(100_000)}`), entry("Lessons/c.txt", "z".repeat(100_000))];
    const scan = await scanEntries(files);
    expect(scan.seen.map((s) => s.kind)).toEqual(["guitarpro", "pdf", null]);
    for (const f of files) {
      expect(f.file.wholeReads).toBe(0);
      expect(f.file.slices).toHaveLength(1);
      const [start, end] = f.file.slices[0] ?? [-1, -1];
      expect(start).toBe(0);
      expect(end).toBeLessThanOrEqual(2048);
    }
    expect(scan.folders).toBe(1);
  });

  it("keeps the order it was given, and files that cannot be read are left out, not fatal", async () => {
    const broken = entry("Lessons/broken.gp5", "x");
    broken.file.slice = () => ({ arrayBuffer: () => Promise.reject(new Error("gone")) });
    const scan = await scanEntries([entry("Lessons/a.gp5", gp5Head()), broken, entry("Lessons/c.gp5", gp5Head("c"))]);
    expect(scan.seen.map((s) => [s.path, s.kind])).toEqual([
      ["Lessons/a.gp5", "guitarpro"],
      ["Lessons/broken.gp5", null],
      ["Lessons/c.gp5", "guitarpro"],
    ]);
  });

  it("stops when it is told to, and answers with what it has", async () => {
    let seen = 0;
    const files = Array.from({ length: 50 }, (_, i) => entry(`d/${String(i)}.gp5`, gp5Head(String(i))));
    for (const f of files) {
      const slice = f.file.slice.bind(f.file);
      f.file.slice = (a, b) => {
        seen++;
        return slice(a, b);
      };
    }
    const scan = await scanEntries(files, () => seen >= 5);
    expect(scan.seen.length).toBeLessThan(50);
    expect(scan.seen.length).toBeGreaterThanOrEqual(5);
  });
});

describe("what was found", () => {
  const scan = async (...files: ReturnType<typeof entry>[]) => scanEntries(files);

  it("counts each kind, the other files and the folders, and says so in words", async () => {
    const s = await scan(
      entry("L/a.gp5", gp5Head("1")),
      entry("L/b.gp5", gp5Head("2")),
      entry("L/Blues/c.gp5", gp5Head("3")),
      entry("L/Blues/d.pdf", PDF_BLANK),
      entry("L/Blues/e.pdf", `${PDF_BLANK} `),
      entry("L/readme.txt", "hi"),
      entry("L/cover.jpg", "jpeg"),
    );
    expect(countsOf(s)).toEqual({ guitarpro: 3, pdf: 2, other: 2, folders: 2 });
    expect(foundWords(countsOf(s))).toBe("Found 3 Guitar Pro files and 2 PDFs in 2 folders.");
  });

  it("says one of a kind in the singular, and leaves a kind that was not found out", async () => {
    expect(foundWords({ guitarpro: 1, pdf: 0, other: 0, folders: 1 })).toBe("Found 1 Guitar Pro file in 1 folder.");
    expect(foundWords({ guitarpro: 0, pdf: 1, other: 4, folders: 3 })).toBe("Found 1 PDF in 3 folders.");
    expect(foundWords({ guitarpro: 4, pdf: 1, other: 0, folders: 0 })).toBe("Found 4 Guitar Pro files and 1 PDF.");
    expect(foundWords({ guitarpro: 0, pdf: 0, other: 9, folders: 2 })).toBe("No Guitar Pro files or PDFs found in 2 folders.");
  });

  it("offers Guitar Pro, PDFs and Both, never a choice with nothing found, and starts on Guitar Pro", async () => {
    const both = countsOf(await scan(entry("a/1.gp5", gp5Head()), entry("a/2.pdf", PDF_BLANK)));
    expect(choicesOf(both)).toEqual(["guitarpro", "pdf", "both"]);
    expect(firstChoice(both)).toBe("guitarpro");
    const pdfs = countsOf(await scan(entry("a/2.pdf", PDF_BLANK)));
    expect(choicesOf(pdfs)).toEqual(["pdf"]);
    expect(firstChoice(pdfs)).toBe("pdf");
    const gps = countsOf(await scan(entry("a/1.gp5", gp5Head())));
    expect(choicesOf(gps)).toEqual(["guitarpro"]);
    expect(choicesOf(countsOf(await scan(entry("a/1.txt", "x"))))).toEqual([]);
  });
});

describe("planOf: what choosing a kind adds", () => {
  const folder = async () =>
    scanEntries([
      entry("L/a.gp5", gp5Head("a")),
      entry("L/b.gp5", gp5Head("b")),
      entry("L/b again.gp5", gp5Head("b")),
      entry("L/c.pdf", PDF_BLANK),
      entry("L/d.pdf", `${PDF_BLANK}%d`),
      entry("L/notes.txt", "hi"),
    ]);

  it("adds every file of the kind, and leaves out the rest, which it counts", async () => {
    const scan = await folder();
    const guitar = planOf(await hashLikelyRepeats(scan, new Set()), "guitarpro");
    expect(guitar.add.map((s: Seen) => s.path)).toEqual(["L/a.gp5", "L/b.gp5"]);
    expect(guitar.repeated).toBe(1);
    expect(guitar.inLibrary).toBe(0);
    expect(guitar.leftOut).toBe(3);
    const pdfs = planOf(await hashLikelyRepeats(scan, new Set()), "pdf");
    expect(pdfs.add.map((s: Seen) => s.path)).toEqual(["L/c.pdf", "L/d.pdf"]);
    expect(pdfs.leftOut).toBe(4);
    const both = planOf(await hashLikelyRepeats(scan, new Set()), "both");
    expect(both.add).toHaveLength(4);
    expect(both.leftOut).toBe(1);
  });

  it("skips what is already in the Library: the same bytes, not the same name", async () => {
    const scan = await folder();
    const library = known(gp5Head("a"), PDF_BLANK);
    const sized = await hashLikelyRepeats(scan, library);
    const guitar = planOf(sized, "guitarpro");
    expect(guitar.inLibrary).toBe(1);
    expect(guitar.add.map((s: Seen) => s.path)).toEqual(["L/b.gp5"]);
    expect(guitar.repeated).toBe(1);
    const both = planOf(sized, "both");
    expect(both.inLibrary).toBe(2);
    expect(both.add.map((s: Seen) => s.path)).toEqual(["L/b.gp5", "L/d.pdf"]);
  });

  it("a different file with the same name and size is added", async () => {
    const scan = await scanEntries([entry("L/x.gp5", gp5Head("1")), entry("M/x.gp5", gp5Head("2"))]);
    const plan = planOf(await hashLikelyRepeats(scan, known(gp5Head("3"))), "guitarpro");
    expect(plan.add).toHaveLength(2);
    expect(plan.repeated).toBe(0);
    expect(plan.inLibrary).toBe(0);
  });

  it("reads a whole file only when its size is one a file in the Library has, or another file here has", async () => {
    const files = [entry("L/a.gp5", gp5Head("a")), entry("L/lonely.gp5", gp5Head("a".repeat(500))), entry("L/b.gp5", gp5Head("bb")), entry("L/b2.gp5", gp5Head("cc"))];
    const scan = await scanEntries(files);
    await hashLikelyRepeats(scan, known(gp5Head("z")));
    // `a` has the size of the one in the Library; `b` and `b2` have each other's size; `lonely` has nobody's.
    expect(files.map((f) => f.file.wholeReads)).toEqual([1, 0, 1, 1]);
  });

  it("never reads one file twice, however often the plan is made", async () => {
    const files = [entry("L/a.gp5", gp5Head("a")), entry("L/b.gp5", gp5Head("a"))];
    const scan = await hashLikelyRepeats(await scanEntries(files), new Set());
    planOf(scan, "guitarpro");
    planOf(scan, "both");
    expect(files.map((f) => f.file.wholeReads)).toEqual([1, 1]);
  });

  it("two real files of different bytes are two items", async () => {
    const scan = await scanEntries([entry("a.gp", GP_HAMMER), entry("b.gp", GP_DROP_D), entry("c.gp", new Uint8Array(GP_HAMMER))]);
    const plan = planOf(await hashLikelyRepeats(scan, new Set()), "guitarpro");
    expect(plan.add.map((s) => s.path)).toEqual(["a.gp", "b.gp"]);
    expect(plan.repeated).toBe(1);
  });
});
