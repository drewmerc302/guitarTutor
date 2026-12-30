/** Adding the files of a folder one after another (UX-13c). */

import type { FileLike, FolderNames, LibraryCommands } from "../../session";

export interface Unread {
  path: string;
  name: string;
  /** The reader's own words. */
  reason: string;
}

export interface Run {
  /** Ids of the items that were added. */
  added: string[];
  unread: Unread[];
  /** Files that were already in the Library, or twice in the folder. */
  skipped: number;
  /** `stopped` is Stop; `room` is a device that has no room left. */
  ended: "done" | "stopped" | "room";
}

export interface RunOptions {
  entries: readonly { file: FileLike; path: string }[];
  /** What the folders say the files are called, by path. */
  names?: ReadonlyMap<string, FolderNames>;
  commands: Pick<LibraryCommands, "findSame" | "importFile" | "acceptImport" | "cancelImport" | "hasRoom">;
  /** Asked before each file: true ends the run, keeping what was added. */
  stopped(): boolean;
  /** Told how many files have been dealt with, before the first and after each. */
  progress?(done: number, total: number): void;
}

/** Lets the page draw and answer between two files. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Takes each file through the session's own reading and adding, with nothing opened and no panel: a file with warnings (a
 * PDF is one) is added all the same, and its warnings stay on its row. Only one file is held at a time: the next is not read
 * until the one before is added. A file that cannot be read is listed with the reader's words, and the run goes on. A file
 * already in the Library, or already added from this folder, is skipped. A device with no room stops the run.
 */
export async function runFolder({ entries, names, commands, stopped, progress }: RunOptions): Promise<Run> {
  const run: Run = { added: [], unread: [], skipped: 0, ended: "done" };
  const total = entries.length;
  progress?.(0, total);
  for (const [i, { file, path }] of entries.entries()) {
    if (stopped()) {
      run.ended = "stopped";
      break;
    }
    const left = (message: string, reason?: string): void => {
      run.unread.push({ path, name: file.name, reason: message });
      // A replaced import is someone else's by now, and not this run's to cancel.
      if (reason !== "replaced") commands.cancelImport();
    };
    if ((await commands.findSame(file)) !== null) run.skipped++;
    else {
      const read = await commands.importFile(file, names?.get(path));
      if (!read.ok) left(read.message, read.reason);
      else {
        const added = await commands.acceptImport("quiet");
        // One the full device would not take is held in memory only: it is not counted as added and kept.
        if (added.ok && added.id !== undefined) {
          if (commands.hasRoom()) run.added.push(added.id);
        } else if (added.ok) left("It could not be added.");
        else left(added.message, added.reason);
      }
    }
    progress?.(i + 1, total);
    if (!commands.hasRoom()) {
      run.ended = "room";
      break;
    }
    await breathe();
  }
  return run;
}
