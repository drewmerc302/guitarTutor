import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Check, Choice, Disclosure, TextField } from "../../design";
import { safeText } from "../../design/text";
import { LIST_NAME_CHARS, useLibrary } from "../../session";
import { entriesOfInput, walkEntries, type FsEntry } from "./entries";
import { choicesOf, countsOf, firstChoice, folderName, foundWords, hashLikelyRepeats, planOf, scanEntries, type Choice as Pick, type Plan, type Entry, type Scan } from "./folder";
import { runFolder, type Run } from "./folderRun";
import type { FocusTarget } from "./focus";

/** Where adding a folder is. */
type Phase =
  | { at: "reading" }
  /** `list` is the name of the list they are to be in, `null` for none. */
  | { at: "found"; scan: Scan; pick: Pick; list: string | null }
  | { at: "adding"; done: number; total: number; stopping: boolean }
  | { at: "ended"; run: Run };

const NAME_CHARS = 120;
const REASON_CHARS = 240;

const plural = (n: number, one: string, many: string): string => `${String(n)} ${n === 1 ? one : many}`;
const PICK_LABELS: Record<Pick, string> = { guitarpro: "Guitar Pro", pdf: "PDFs", both: "Both" };

export interface FolderAdd {
  /** The panel, or nothing. */
  panel: ReactNode;
  /** A folder chosen in the file dialog. */
  picked(files: readonly File[]): void;
  /** Folders dropped on the page, and the files that came with them. */
  dropped(folders: readonly FsEntry[], files: readonly File[]): void;
  /** A folder is being read or added: files are not taken meanwhile. */
  busy: boolean;
}

interface FolderDeps {
  /** A file is in hand, or one has just been read: a folder is not started over it. */
  fileInHand: boolean;
  say(text: string): void;
  focusSoon(target: FocusTarget): void;
}

/**
 * Adding a folder (UX-13c): the folder is read for what it holds (the first bytes of each file only), a panel says what was
 * found and asks what to add, then the files are added one after another with a line and Stop. At the end one note says how
 * many were added and how many could not be read, and the ones that could not are listed.
 */
export function useFolderAdd({ fileInHand, say, focusSoon }: FolderDeps): FolderAdd {
  const { commands } = useLibrary();
  const [phase, setPhase] = useState<Phase | null>(null);
  /** Changes when what is being read is given up on, so that the reading that was going on does not show its answer. */
  const turn = useRef(0);
  /** Stop: the files added so far are kept and no more are added. */
  const stop = useRef(false);
  // A screen that goes away stops what it started.
  useEffect(
    () => () => {
      turn.current++;
      stop.current = true;
    },
    [],
  );

  const start = (gather: (givenUp: () => boolean) => Promise<Entry[]>): void => {
    if (phase !== null && phase.at !== "ended") return say("A folder is already being read or added.");
    if (fileInHand) return say("Finish adding the file first.");
    const mine = ++turn.current;
    const givenUp = (): boolean => turn.current !== mine;
    setPhase({ at: "reading" });
    say("Reading the folder.");
    void (async () => {
      try {
        const entries = await gather(givenUp);
        const scan = await scanEntries(entries, givenUp);
        const known = await commands.fingerprints();
        await hashLikelyRepeats(scan, known, givenUp);
        if (givenUp()) return;
        setPhase({ at: "found", scan, pick: firstChoice(countsOf(scan)), list: null });
      } catch {
        if (!givenUp()) {
          setPhase(null);
          say("The folder could not be read.");
        }
      }
    })();
  };

  const close = (): void => {
    turn.current++;
    setPhase(null);
    focusSoon((box) => box.querySelector<HTMLElement>("[data-add-folder]") ?? box.querySelector<HTMLElement>("[data-add-file]"));
  };

  const add = ({ add: entries, hashes }: Plan, list: string | null): void => {
    stop.current = false;
    setPhase({ at: "adding", done: 0, total: entries.length, stopping: false });
    say(`Adding ${plural(entries.length, "file", "files")}.`);
    focusSoon((box) => box.querySelector<HTMLElement>("[data-folder-stop]"));
    void runFolder({
      entries,
      commands,
      stopped: () => stop.current,
      progress: (done, total) => setPhase((p) => (p?.at === "adding" ? { ...p, done, total } : p)),
    }).then((run) => {
      commands.noteFolderAdded(run.added, run.unread.length);
      if (list !== null) {
        const ids = [...commands.itemsWith(hashes), ...run.added];
        const r = ids.length === 0 ? null : commands.fillList(list, ids);
        if (r?.ok === true) commands.showList(r.id ?? null);
      }
      if (run.ended === "done" && run.unread.length === 0) {
        setPhase(null);
        focusSoon((box) => box.querySelector<HTMLElement>("[data-add-file]"));
      } else {
        setPhase({ at: "ended", run });
        focusSoon((box) => box.querySelector<HTMLElement>("[data-folder-heading]"));
      }
      say(run.ended === "room" ? "There is no room left on this device. Adding stopped." : run.added.length === 0 ? "Nothing was added." : `Added ${plural(run.added.length, "file", "files")}.`);
    });
  };

  const panel =
    phase === null ? null : (
      <Panel
        phase={phase}
        onPick={(pick) => {
          // The button and the lines under the choice change with it: the new count is said.
          if (phase.at === "found") {
            const n = planOf(phase.scan, pick).add.length;
            say(n > 0 ? `Add ${plural(n, "file", "files")}` : "Nothing new to add.");
          }
          setPhase((p) => (p?.at === "found" ? { ...p, pick } : p));
        }}
        onList={(list) => setPhase((p) => (p?.at === "found" ? { ...p, list } : p))}
        onAdd={add}
        onCancel={close}
        onStop={() => {
          stop.current = true;
          setPhase((p) => (p?.at === "adding" ? { ...p, stopping: true } : p));
        }}
      />
    );

  return {
    panel,
    picked: (files) => start(() => Promise.resolve(entriesOfInput(files))),
    dropped: (folders, files) => start(async (givenUp) => [...entriesOfInput(files), ...(await walkEntries(folders, givenUp))]),
    busy: phase !== null && phase.at !== "ended",
  };
}

interface PanelProps {
  phase: Phase;
  onPick(pick: Pick): void;
  onList(name: string | null): void;
  onAdd(plan: Plan, list: string | null): void;
  onCancel(): void;
  onStop(): void;
}

export function Panel({ phase, onPick, onList, onAdd, onCancel, onStop }: PanelProps): ReactNode {
  const heading = useRef<HTMLHeadingElement>(null);
  const arrived = useRef<Phase["at"] | null>(null);
  useEffect(() => {
    // What was found is the news: the heading that says it takes the focus.
    if (arrived.current !== phase.at && phase.at === "found") heading.current?.focus();
    arrived.current = phase.at;
  }, [phase.at]);

  if (phase.at === "reading") {
    return (
      <section className="lib-import lib-folder" aria-label="Adding a folder">
        <div className="lib-import-head">
          <div className="lib-import-title">
            <h2 className="lib-import-name" data-folder-heading="" tabIndex={-1}>
              Reading the folder
            </h2>
          </div>
          <div className="lib-buttons">
            <Button onClick={onCancel}>Cancel</Button>
          </div>
        </div>
        <progress className="lib-progress" aria-label="Reading the folder" />
      </section>
    );
  }

  if (phase.at === "found") {
    const counts = countsOf(phase.scan);
    const choices = choicesOf(counts);
    const plan = planOf(phase.scan, phase.pick);
    const { list } = phase;
    // A list can be made of songs that are here already too.
    const listOnly = plan.add.length === 0 && plan.inLibrary > 0 && list !== null;
    const unnamed = list?.trim() === "";
    return (
      <section className="lib-import lib-folder" aria-label="Adding a folder">
        <div className="lib-import-head">
          <div className="lib-import-title">
            <h2 ref={heading} className="lib-import-name" data-folder-heading="" tabIndex={-1}>
              {foundWords(counts)}
            </h2>
          </div>
          <div className="lib-buttons">
            {plan.add.length > 0 || listOnly ? (
              <Button large aria-disabled={unnamed ? true : undefined} onClick={unnamed ? undefined : () => onAdd(plan, list)}>
                {listOnly ? "Make the list" : `Add ${plural(plan.add.length, "file", "files")}`}
              </Button>
            ) : null}
            <Button onClick={onCancel}>Cancel</Button>
          </div>
        </div>
        {choices.length > 1 ? <Choice legend="What to add" options={choices.map((c) => ({ value: c, label: PICK_LABELS[c] }))} value={phase.pick} onChange={onPick} /> : null}
        {plan.add.length + plan.inLibrary === 0 ? null : (
          <div className="lib-folder-list">
            <Check label="Add every file from this import to a new list" checked={list !== null} onChange={(on) => onList(on ? folderName(phase.scan).slice(0, LIST_NAME_CHARS) : null)} />
            {list === null ? null : <TextField label="Name of the list" value={list} maxLength={LIST_NAME_CHARS} autoComplete="off" onChange={onList} />}
          </div>
        )}
        {choices.length === 0 ? null : (
          <div className="lib-folder-lines">
            {plan.inLibrary > 0 ? <p className="lib-line">{`${String(plan.inLibrary)} ${plan.inLibrary === 1 ? "is" : "are"} already in your songs and will be skipped.`}</p> : null}
            {plan.repeated > 0 ? <p className="lib-line">{`${String(plan.repeated)} ${plan.repeated === 1 ? "is" : "are"} the same file as another in the folder and will be skipped.`}</p> : null}
            {plan.add.length === 0 ? <p className="lib-line">Nothing new to add.</p> : null}
            {plan.leftOut > 0 ? <p className="lib-quiet">{`${plural(plan.leftOut, "other file is", "other files are")} left out.`}</p> : null}
          </div>
        )}
      </section>
    );
  }

  if (phase.at === "adding") {
    return (
      <section className="lib-import lib-folder" aria-label="Adding a folder">
        <div className="lib-import-head">
          <div className="lib-import-title">
            <p className="lib-import-name" data-folder-progress="">{`Adding ${String(Math.min(phase.done + 1, phase.total))} of ${String(phase.total)}`}</p>
          </div>
          <div className="lib-buttons">
            <Button data-folder-stop="" aria-disabled={phase.stopping ? true : undefined} onClick={phase.stopping ? undefined : onStop}>
              {phase.stopping ? "Stopping" : "Stop"}
            </Button>
          </div>
        </div>
        <progress className="lib-progress" aria-label="Adding the folder" max={phase.total} value={phase.done} />
      </section>
    );
  }

  const { run } = phase;
  const unread = plural(run.unread.length, "file", "files");
  return (
    <section className="lib-import lib-folder" aria-label="Adding a folder">
      <div className="lib-import-head">
        <div className="lib-import-title">
          <h2 className="lib-import-name" data-folder-heading="" tabIndex={-1}>
            {run.ended === "room" ? "There is no room left" : run.ended === "stopped" ? "Stopped" : `${unread} could not be read.`}
          </h2>
        </div>
        <div className="lib-buttons">
          <Button onClick={onCancel}>Close</Button>
        </div>
      </div>
      {run.ended === "room" ? (
        <p className="lib-line">
          {`There is no room left on this device, so adding stopped. ${plural(run.added.length, "file was", "files were")} added and kept.`}
        </p>
      ) : null}
      {run.ended === "stopped" ? <p className="lib-line">{`${plural(run.added.length, "file was", "files were")} added before Stop and kept.`}</p> : null}
      {run.unread.length === 0 ? null : (
        <>
          {run.ended === "done" ? null : <p className="lib-line">{`${unread} could not be read.`}</p>}
          <Disclosure summary={`Show the ${String(run.unread.length)}`}>
            <ul className="lib-unread" aria-label="Files that could not be read">
              {run.unread.map((u) => (
                <li key={u.path}>
                  <bdi className="lib-unread-name">{safeText(u.name, NAME_CHARS)}</bdi> <bdi className="lib-quiet">{safeText(u.reason, REASON_CHARS)}</bdi>
                </li>
              ))}
            </ul>
          </Disclosure>
        </>
      )}
    </section>
  );
}
