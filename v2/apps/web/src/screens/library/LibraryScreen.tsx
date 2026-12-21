import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Heading } from "../../design";
import { useLibrary, useShell } from "../../session";
import { ImportPanel } from "./ImportPanel";
import { LibraryList } from "./LibraryList";
import { ProgressionBuilder } from "./ProgressionBuilder";
import { usePageDrop } from "./drop";
import { enqueue, finishOne, NO_BATCH, placeWords, takeNext, type Batch } from "./queue";
import "./library.css";

type View = "list" | "builder";

/**
 * The library: what has been added, adding a file (dropped anywhere on the page, or
 * chosen), and the progression builder. Files that come together are read one after
 * another, each with its own report to accept or cancel.
 */
export function LibraryScreen(): ReactNode {
  const { state, commands } = useLibrary();
  const notice = useShell((s) => s.storageNotice);
  const [view, setView] = useState<View>("list");
  const [batch, setBatch] = useState<Batch<File>>(NO_BATCH);
  const [size, setSize] = useState<number | null>(null);
  const [renaming, setRenaming] = useState(0);
  const editing = useCallback((on: boolean): void => setRenaming((n) => n + (on ? 1 : -1)), []);

  // The file being read, and whether the session has shown it yet: it is finished when it goes away again.
  const inHand = useRef<File | null>(null);
  const shown = useRef(false);
  const fileName = state.importing.fileName;
  const latestName = useRef(fileName);
  useEffect(() => {
    latestName.current = fileName;
  });

  const add = (files: readonly File[]): void => {
    if (files.length === 0) return;
    setView("list");
    // A report or a failure still on screen gives way to the files that come after it.
    if (inHand.current !== null && state.importing.vm.status === "failed") commands.cancelImport();
    setBatch((b) => enqueue(b, files));
  };
  const over = usePageDrop(add);

  useEffect(() => {
    if (inHand.current === null) {
      if (fileName !== null) return;
      const next = takeNext(batch);
      if (next === null) return;
      const file = next.file;
      inHand.current = file;
      shown.current = false;
      setSize(file.size);
      setBatch(next.batch);
      void commands.importFile(file).then(() => {
        // Refused before anything was shown: this one is over.
        if (inHand.current === file && !shown.current && latestName.current === null) {
          inHand.current = null;
          setBatch((b) => finishOne(b));
        }
      });
      return;
    }
    if (fileName !== null) {
      shown.current = true;
    } else if (shown.current) {
      inHand.current = null;
      shown.current = false;
      setSize(null);
      setBatch((b) => finishOne(b));
    }
  }, [batch, fileName, commands]);

  const cancelRest = (): void => setBatch({ waiting: [], total: 1, done: 0 });

  return (
    <div className="lib" data-dropping={over ? "" : undefined}>
      {over ? (
        <div className="lib-drop" aria-hidden="true">
          <p>Drop to add</p>
        </div>
      ) : null}
      {view === "builder" ? (
        <ProgressionBuilder onBack={() => setView("list")} />
      ) : (
        <>
          <Heading level={1} ruled>
            Library
          </Heading>
          {notice === null ? null : <p className="lib-notice">{notice}</p>}
          {state.message === null || renaming > 0 ? null : (
            <p role="alert" className="lib-alert">
              {state.message}
            </p>
          )}
          <ImportPanel place={placeWords(batch)} size={size} waiting={batch.waiting.length} onCancelRest={cancelRest} onFiles={add} />
          <LibraryList onBuilder={() => setView("builder")} onFiles={add} onEditing={editing} />
        </>
      )}
    </div>
  );
}
