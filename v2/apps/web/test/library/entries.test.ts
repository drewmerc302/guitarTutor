import { describe, expect, it } from "vitest";
import { entriesOfInput, folderPickable, walkEntries, type FsEntry } from "../../src/screens/library/entries";
import { fakeFile } from "./support/files";

/** A folder as the browser's drop hands it over: a reader that gives its entries `batch` at a time, as Chrome does with 100. */
function dir(name: string, children: readonly FsEntry[], batch = 100): FsEntry {
  let at = 0;
  return {
    isFile: false,
    isDirectory: true,
    name,
    createReader: () => ({
      readEntries(ok) {
        const next = children.slice(at, at + batch);
        at += batch;
        ok(next);
      },
    }),
  };
}
const file = (name: string): FsEntry => ({
  isFile: true,
  isDirectory: false,
  name,
  file: (ok) => ok(fakeFile(name, `bytes of ${name}`) as unknown as File),
});

describe("a folder dropped on the page", () => {
  it("is read whole: every batch of the reader, not only the first 100, and the subfolders", async () => {
    const many = Array.from({ length: 250 }, (_, i) => file(`song ${String(i).padStart(3, "0")}.gp5`));
    const entries = await walkEntries([dir("Lessons", [...many, dir("Blues", [file("slow.gp5"), dir("Deep", [file("deeper.pdf")])])])]);
    expect(entries).toHaveLength(252);
    expect(entries.filter((e) => e.path.startsWith("Lessons/song ")).length).toBe(250);
    expect(entries.map((e) => e.path)).toContain("Lessons/Blues/slow.gp5");
    expect(entries.map((e) => e.path)).toContain("Lessons/Blues/Deep/deeper.pdf");
    expect(entries[0]?.file.name).toBe("song 000.gp5");
  });

  it("takes a file dropped with it, by its own name, and several folders", async () => {
    const entries = await walkEntries([file("loose.gp5"), dir("A", [file("a.gp5")]), dir("B", [file("b.gp5")])]);
    expect(entries.map((e) => e.path)).toEqual(["loose.gp5", "A/a.gp5", "B/b.gp5"]);
  });

  it("goes on past a file or a folder the browser will not give", async () => {
    const bad: FsEntry = { isFile: true, isDirectory: false, name: "bad.gp5", file: (_ok, fail) => fail(new Error("denied")) };
    const worse: FsEntry = { isFile: false, isDirectory: true, name: "locked", createReader: () => ({ readEntries: (_ok, fail) => fail(new Error("denied")) }) };
    const entries = await walkEntries([dir("D", [file("a.gp5"), bad, worse, file("z.gp5")])]);
    expect(entries.map((e) => e.path)).toEqual(["D/a.gp5", "D/z.gp5"]);
  });

  it("stops reading when it is told to", async () => {
    let seen = 0;
    const many = Array.from({ length: 500 }, (_, i) => ({ ...file(`s${String(i)}.gp5`), file: (ok: (f: File) => void) => (seen++, ok(fakeFile("x", "x") as unknown as File)) }));
    const entries = await walkEntries([dir("D", many, 50)], () => seen >= 120);
    expect(entries.length).toBeLessThan(500);
    expect(entries.length).toBeGreaterThanOrEqual(100);
  });
});

describe("a folder chosen in the file dialog", () => {
  it("has each file's place in its relative path", () => {
    const a = Object.assign(fakeFile("a.gp5", "x"), { webkitRelativePath: "Lessons/a.gp5" });
    const b = Object.assign(fakeFile("b.gp5", "x"), { webkitRelativePath: "Lessons/Blues/b.gp5" });
    const c = Object.assign(fakeFile("c.gp5", "x"), { webkitRelativePath: "" });
    expect(entriesOfInput([a, b, c] as unknown as File[]).map((e) => e.path)).toEqual(["Lessons/a.gp5", "Lessons/Blues/b.gp5", "c.gp5"]);
  });
});

describe("where the browser can pick a folder", () => {
  it("is told by the input element, and the button is shown only there", () => {
    expect(folderPickable({ webkitdirectory: false })).toBe(true);
    expect(folderPickable({})).toBe(false);
    expect(folderPickable(null)).toBe(false);
  });
});
