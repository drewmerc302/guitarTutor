/** Where the files of a folder come from: a folder chosen in the file dialog, or one dropped on the page (UX-13c). */

import type { Entry } from "./folder";

/** The part of the browser's `FileSystemEntry` that is used (a dropped file or folder; Chrome, Safari and Firefox have it as `webkitGetAsEntry`). */
export interface FsEntry {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?(ok: (file: File) => void, fail: (error: unknown) => void): void;
  createReader?(): { readEntries(ok: (entries: FsEntry[]) => void, fail: (error: unknown) => void): void };
}

/** Whether the browser can pick a folder, told by an input element made for the purpose (`null` where there is no page to ask). */
export const folderPickable = (input: object | null): boolean => input !== null && "webkitdirectory" in input;

/** A folder chosen in the file dialog: each file knows its place in it (`webkitRelativePath`, "Lessons/Blues/slow.gp5"). */
export function entriesOfInput(files: readonly File[]): Entry[] {
  return files.map((file) => ({ file, path: file.webkitRelativePath === "" ? file.name : file.webkitRelativePath }));
}

/** The entries of a directory, every batch of them: a reader gives at most 100 (Chrome) at a time, until it gives none. */
async function listOf(dir: FsEntry): Promise<FsEntry[]> {
  const reader = dir.createReader?.();
  if (reader === undefined) return [];
  const all: FsEntry[] = [];
  for (;;) {
    const batch = await new Promise<FsEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return all;
    all.push(...batch);
  }
}

const fileOf = (entry: FsEntry): Promise<File> =>
  new Promise((resolve, reject) => {
    if (entry.file === undefined) reject(new Error("not a file"));
    else entry.file(resolve, reject);
  });

/**
 * Every file in what was dropped: files as they are, folders read to the bottom, in the order the browser gives them. A
 * file or a folder the browser will not give is left out; the rest goes on. `stopped` ends the reading early.
 */
export async function walkEntries(roots: readonly FsEntry[], stopped: () => boolean = () => false): Promise<Entry[]> {
  const found: Entry[] = [];
  async function walk(entry: FsEntry, prefix: string): Promise<void> {
    if (stopped()) return;
    const path = `${prefix}${entry.name}`;
    if (entry.isDirectory) {
      let children: FsEntry[];
      try {
        children = await listOf(entry);
      } catch {
        return;
      }
      for (const child of children) await walk(child, `${path}/`);
      return;
    }
    try {
      found.push({ file: await fileOf(entry), path });
    } catch {
      // A file the browser will not give is left out.
    }
  }
  for (const root of roots) await walk(root, "");
  return found;
}
