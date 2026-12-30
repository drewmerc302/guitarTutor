/**
 * Adding a folder (UX-13c): what a folder holds, told by the first bytes of each file, and what each choice in the panel
 * would add. Only the first bytes are read to tell the kinds; a whole file is read only when its size is one that a file
 * already in the Library has, or another file in the folder has, because only then can it be the same file twice.
 */

import { isPdf } from "../../import/pdf";
import { hashBytes, sizeOfHash } from "../../import/hash";

/** What a file is, for the folder's purpose. Anything else is left out. */
export type Kind = "guitarpro" | "pdf";
/** What the player chooses to add. */
export type Choice = Kind | "both";

/** A file as the browser hands it over: the first bytes are read with `slice`, the whole of it with `arrayBuffer`. */
export interface FolderFile {
  readonly name: string;
  readonly size: number;
  slice(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> };
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** A file and its place in the folder, "Lessons/Blues/slow.gp5". */
export interface Entry {
  file: FolderFile;
  path: string;
}

/** An entry once it has been looked at. */
export interface Seen extends Entry {
  /** `null` for a file that is neither. */
  kind: Kind | null;
  /** Of the whole file, made only for a file that could be a repeat. */
  hash?: string;
  /** The Library has a file with the same bytes. */
  inLibrary?: boolean;
}

export interface Scan {
  seen: Seen[];
  /** Folders the files are in, subfolders included. */
  folders: number;
}

export interface Counts {
  guitarpro: number;
  pdf: number;
  other: number;
  folders: number;
}

/** How much of a file is read to tell what it is: a PDF may begin a kilobyte in (`isPdf`), a Guitar Pro 3 to 5 file at the second byte. */
const HEAD_BYTES = 1100;
/** Files looked at at once. */
const AT_ONCE = 16;

const startsWith = (bytes: Uint8Array, at: number, ascii: string): boolean => {
  if (bytes.length < at + ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) if (bytes[at + i] !== ascii.charCodeAt(i)) return false;
  return true;
};

/**
 * What a file is, from its first bytes and its name. Guitar Pro 3 to 5 begin with a length byte and `FICHIER GUITAR PRO`,
 * Guitar Pro 6 with `BCFZ` or `BCFS`, and Guitar Pro 7 and later are a zip, which only its name (`.gp`) tells from other zips
 * (the importer reads the zip's directory, at the end of the file). A PDF is told by `%PDF-`, not by its name. The same
 * marks as the importer's detection, which is not loaded here: it brings the whole importer with it.
 */
export function kindOf(head: Uint8Array, name: string): Kind | null {
  if (isPdf(head, name)) return "pdf";
  const prefix = "FICHIER GUITAR PRO v";
  if (startsWith(head, 1, prefix) && [0x33, 0x34, 0x35].includes(head[1 + prefix.length] ?? 0)) return "guitarpro";
  if (startsWith(head, 0, "BCFZ") || startsWith(head, 0, "BCFS")) return "guitarpro";
  if (startsWith(head, 0, "PK\u0003\u0004") && /\.gp$/iu.test(name)) return "guitarpro";
  return null;
}

/** How many folders the paths are in: every folder above a file, each once. */
export function foldersIn(paths: readonly string[]): number {
  const dirs = new Set<string>();
  for (const path of paths) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
  }
  return dirs.size;
}

/** Looks at the first bytes of each file, a few at a time, in order. A file that cannot be read is neither kind. `stopped` ends it early. */
export async function scanEntries(entries: readonly Entry[], stopped: () => boolean = () => false): Promise<Scan> {
  const seen: Seen[] = [];
  for (let at = 0; at < entries.length && !stopped(); at += AT_ONCE) {
    const group = entries.slice(at, at + AT_ONCE);
    seen.push(
      ...(await Promise.all(
        group.map(async (entry): Promise<Seen> => {
          try {
            const head = new Uint8Array(await entry.file.slice(0, HEAD_BYTES).arrayBuffer());
            return { ...entry, kind: kindOf(head, entry.file.name) };
          } catch {
            return { ...entry, kind: null };
          }
        }),
      )),
    );
  }
  return { seen, folders: foldersIn(seen.map((s) => s.path)) };
}

export function countsOf(scan: Scan): Counts {
  const count = (kind: Kind | null): number => scan.seen.filter((s) => s.kind === kind).length;
  return { guitarpro: count("guitarpro"), pdf: count("pdf"), other: count(null), folders: scan.folders };
}

const plural = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`;

/** "Found 214 Guitar Pro files and 96 PDFs in 120 folders." */
export function foundWords(counts: Counts): string {
  const where = counts.folders === 0 ? "" : ` in ${plural(counts.folders, "folder", "folders")}`;
  const parts = [counts.guitarpro > 0 ? plural(counts.guitarpro, "Guitar Pro file", "Guitar Pro files") : "", counts.pdf > 0 ? plural(counts.pdf, "PDF", "PDFs") : ""].filter((p) => p !== "");
  return parts.length === 0 ? `No Guitar Pro files or PDFs found${where}.` : `Found ${parts.join(" and ")}${where}.`;
}

/** What a list of the folder would be called: the folder that all of the files are in, or nothing where there is not one. */
export function folderName(scan: Scan): string {
  const [first, ...rest] = new Set(scan.seen.map((s) => (s.path.includes("/") ? (s.path.split("/")[0] ?? "") : "")));
  return rest.length === 0 ? (first ?? "") : "";
}

/** The choices to offer: a kind with nothing found is not one, and Both is one only when there are two kinds. */
export function choicesOf(counts: Counts): Choice[] {
  const kinds: Kind[] = [...(counts.guitarpro > 0 ? (["guitarpro"] as const) : []), ...(counts.pdf > 0 ? (["pdf"] as const) : [])];
  return kinds.length === 2 ? [...kinds, "both"] : kinds;
}

/** Guitar Pro to start with, when there is any. */
export const firstChoice = (counts: Counts): Choice => (counts.guitarpro > 0 ? "guitarpro" : "pdf");

/**
 * Reads the whole of each file that could be a repeat, and nothing else: one with the size of a file in the Library, or of
 * another file in the folder. One at a time, so that only one file's bytes are held. A file whose hash is among `known` is
 * marked as in the Library. `scan` is changed and answered.
 */
export async function hashLikelyRepeats(scan: Scan, known: ReadonlySet<string>, stopped: () => boolean = () => false): Promise<Scan> {
  const sizes = new Set([...known].map(sizeOfHash));
  const alike = new Map<number, number>();
  for (const s of scan.seen) if (s.kind !== null) alike.set(s.file.size, (alike.get(s.file.size) ?? 0) + 1);
  for (const s of scan.seen) {
    if (stopped()) break;
    if (s.kind === null || s.hash !== undefined) continue;
    if (!sizes.has(s.file.size) && (alike.get(s.file.size) ?? 0) < 2) continue;
    try {
      s.hash = hashBytes(new Uint8Array(await s.file.arrayBuffer()));
    } catch {
      continue;
    }
    if (known.has(s.hash)) s.inLibrary = true;
  }
  return scan;
}

export interface Plan {
  /** The files to add, in order. */
  add: Seen[];
  /** Of the kind chosen, but the Library has them. */
  inLibrary: number;
  /** The hashes of all of the kind chosen that have one: those the Library has are told by it. */
  hashes: string[];
  /** Of the kind chosen, but the same as one before it in the folder. */
  repeated: number;
  /** In the folder, but not of the kind chosen (the other kind, or neither). */
  leftOut: number;
}

/** What a choice would add, once the files that could be repeats have their hashes. */
export function planOf(scan: Scan, choice: Choice): Plan {
  const taken = new Set<string>();
  const plan: Plan = { add: [], inLibrary: 0, hashes: [], repeated: 0, leftOut: 0 };
  for (const s of scan.seen) {
    if (s.kind === null || (choice !== "both" && s.kind !== choice)) plan.leftOut++;
    else if (s.inLibrary === true) {
      plan.inLibrary++;
      if (s.hash !== undefined) plan.hashes.push(s.hash);
    }
    else if (s.hash !== undefined && taken.has(s.hash)) plan.repeated++;
    else {
      if (s.hash !== undefined) taken.add(s.hash);
      plan.add.push(s);
    }
  }
  return plan;
}
