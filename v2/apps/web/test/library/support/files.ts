/** Files as the browser hands them over, for the tests of adding a folder (UX-13c): bytes in memory, with the calls they get written down. */

import { readFileSync } from "node:fs";
import type { Entry, FolderFile } from "../../../src/screens/library/folder";

export interface FakeFile extends FolderFile {
  /** Every `slice(start, end)` asked for. */
  slices: [number, number][];
  /** How many times the whole file was read. */
  wholeReads: number;
}

export function fakeFile(name: string, content: string | Uint8Array): FakeFile {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  const file: FakeFile = {
    name,
    size: bytes.length,
    slices: [],
    wholeReads: 0,
    arrayBuffer() {
      file.wholeReads++;
      return Promise.resolve(new Uint8Array(bytes).buffer);
    },
    slice(start, end) {
      file.slices.push([start, end]);
      return { arrayBuffer: () => Promise.resolve(new Uint8Array(bytes.subarray(start, end)).buffer) };
    },
  };
  return file;
}

/** A file at a path in a folder: the name is the last part of the path. */
export function entry(path: string, content: string | Uint8Array): Entry & { file: FakeFile } {
  return { path, file: fakeFile(path.split("/").pop() ?? path, content) };
}

const here = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`./files/${name}`, import.meta.url)));
/** Two real Guitar Pro 7 files (zip), written by alphaTab's own exporter from the fixtures hammer-pull and drop-d-capo2. */
export const GP_HAMMER = here("hammer-pull.gp");
export const GP_DROP_D = here("drop-d-capo2.gp");

/** The start of a Guitar Pro 5 file: a length byte, then the name of the format. */
export const gp5Head = (rest = ""): Uint8Array => new TextEncoder().encode(`\u0018FICHIER GUITAR PRO v5.10${rest}`);
export const PDF_BLANK = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
