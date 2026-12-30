import type { ReactNode } from "react";
import { Button, Disclosure } from "../../design";
import { safeText } from "../../design/text";
import { fileCount } from "./text";

/** A file of a run that was not added, and why. */
export interface NotAdded {
  key: string;
  name: string;
  reason: string;
}

const NAME_CHARS = 120;
const REASON_CHARS = 240;
/** How many files are listed as they are; more are folded up. */
const LISTED = 5;

/** The files that were not added for one cause, each by its name with the reason. */
export function NotAddedList({ label, files }: { label: string; files: readonly NotAdded[] }): ReactNode {
  const list = (
    <ul className="lib-unread" aria-label={label}>
      {files.map((f) => (
        <li key={f.key}>
          <bdi className="lib-unread-name">{safeText(f.name, NAME_CHARS)}</bdi> <bdi className="lib-quiet">{safeText(f.reason, REASON_CHARS)}</bdi>
        </li>
      ))}
    </ul>
  );
  return files.length > LISTED ? <Disclosure summary={`Show the ${String(files.length)}`}>{list}</Disclosure> : list;
}

/** What a run of files came to, those of a folder and those chosen or dropped together alike. It stays until it is closed. */
export function RunReport({ label, heading, onClose, children }: { label: string; heading: string; onClose(): void; children?: ReactNode }): ReactNode {
  return (
    <section className="lib-import lib-folder" aria-label={label}>
      <div className="lib-import-head">
        <div className="lib-import-title">
          <h2 className="lib-import-name" data-run-heading="" tabIndex={-1}>
            {heading}
          </h2>
        </div>
        <div className="lib-buttons">
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
      {children}
    </section>
  );
}

/** What became of the files that were chosen or dropped together. */
export interface FilesRun {
  /** Ids of the items that were added. */
  added: readonly string[];
  already: readonly NotAdded[];
  unread: readonly NotAdded[];
}

/** The two groups that were not added, in words. */
export const alreadyWords = (n: number): string => `${fileCount(n)} ${n === 1 ? "was" : "were"} already in your songs.`;
export const unreadWords = (n: number): string => `${fileCount(n)} could not be read.`;

/** The report of files that came together. `left` is how many of the added ones are still there: Undo takes them out while it stands. */
export function FilesReport({ run, left, onClose }: { run: FilesRun; left: number; onClose(): void }): ReactNode {
  const { added, already, unread } = run;
  const heading = added.length === 0 ? "Nothing was added" : left === 0 ? "The added files were taken out again" : `Added ${fileCount(added.length)}`;
  return (
    <RunReport label="Adding files" heading={heading} onClose={onClose}>
      {already.length === 0 ? null : (
        <div>
          <p className="lib-line">{alreadyWords(already.length)}</p>
          <NotAddedList label="Files that were already in your songs" files={already} />
        </div>
      )}
      {unread.length === 0 ? null : (
        <div>
          <p className="lib-line">{unreadWords(unread.length)}</p>
          <NotAddedList label="Files that could not be read" files={unread} />
        </div>
      )}
    </RunReport>
  );
}
