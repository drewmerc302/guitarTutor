import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLibrary, useShell } from "../../session";
import { ImportPanel } from "./ImportPanel";
import { LibraryList } from "./LibraryList";
import { ProgressionBuilder } from "./ProgressionBuilder";
import { usePageDrop } from "./drop";
import { howToAdd, needsConfirm } from "./addFlow";
import { pick, useFocusSoon } from "./focus";
import { enqueue, finishOne, forgetOne, NO_BATCH, placeWords, takeNext, type Batch } from "./queue";
import { cancelledWords, importSaid } from "./report";
import "./library.css";

type View = "list" | "builder";

/** Something told to the player. A new `n` makes the same words be told again. */
interface Said {
  n: number;
  text: string;
}

/**
 * The library: what has been added, adding a file (dropped anywhere on the page, or
 * chosen), and the progression builder. Files that come together are read one after
 * another, each with its own report to accept or cancel.
 */
export function LibraryScreen(): ReactNode {
  const { state, commands } = useLibrary();
  const notice = useShell((s) => s.storageNotice);
  const root = useRef<HTMLDivElement>(null);
  const focusSoon = useFocusSoon(root);
  const [view, setView] = useState<View>("list");
  const [batch, setBatch] = useState<Batch<File>>(NO_BATCH);
  const [size, setSize] = useState<number | null>(null);
  /** The refusal an open name box shows: it is not told again above the list. */
  const [shownError, setShownError] = useState<string | null>(null);
  const [said, setSaid] = useState<Said>({ n: 0, text: "" });
  const say = useCallback((text: string): void => setSaid((s) => ({ n: s.n + 1, text })), []);
  /** How many files have been taken in hand so far. */
  const [served, setServed] = useState(0);
  /** What became of the file that was in hand when `at` files had been taken: said only while no later file has been taken. */
  const [after, setAfter] = useState<{ at: number; text: string } | null>(null);
  /** The file in hand failed and is being replaced by files the player chose: it does not count in the run. */
  const replacing = useRef(false);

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
    if (inHand.current !== null && state.importing.vm.status === "failed") {
      replacing.current = true;
      commands.cancelImport();
    }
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
      setServed((n) => n + 1);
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
      const forget = replacing.current;
      replacing.current = false;
      setBatch((b) => (forget ? forgetOne(b) : finishOne(b)));
    }
  }, [batch, fileName, commands]);

  // A file with nothing to warn about is added at once: alone it opens in Play, among others it is added and the Library stays (UX-10a).
  const [added, setAdded] = useState<readonly string[]>([]);
  const keep = (id: string | undefined): void => {
    if (id !== undefined) setAdded((ids) => [...ids, id]);
  };
  const handled = useRef(0);
  const { importing } = state;
  const readyReport = importing.vm.status === "done" ? importing.vm.report : null;
  useEffect(() => {
    if (importing.fileName === null || readyReport === null || !importing.canAccept || importing.saving) return;
    // Only a file this screen took in hand: one read by a command from elsewhere is not its to add.
    if (inHand.current === null || handled.current === served || needsConfirm(readyReport, placeWords(batch) === null)) return;
    handled.current = served;
    const how = howToAdd(placeWords(batch) === null);
    void commands.acceptImport(how).then((r) => {
      if (!r.ok) return;
      if (how === "quiet") keep(r.id);
      setAfter(null);
      // The panel was never shown: the focus goes to the new row, as it does when the panel's own button adds it.
      focusSoon((box) => (r.id === undefined ? pick(box, "[data-add-file]") : pick(box, `[data-row-id="${CSS.escape(r.id)}"] [data-row-verb]`)));
    });
  }, [importing.fileName, importing.canAccept, importing.saving, readyReport, served, batch, commands, focusSoon]);
  // The run is over: one note says what was added from it.
  useEffect(() => {
    if (batch.total !== 0 || added.length === 0) return;
    setAdded([]);
    commands.noteAdded(added);
  }, [batch, added, commands]);

  const cancelRest = (): void => setBatch({ waiting: [], total: 1, done: 0 });

  const toBuilder = (): void => {
    setView("builder");
    focusSoon((box) => pick(box, "h1"));
  };
  const toList = (): void => {
    setView("list");
    focusSoon((box) => pick(box, "[data-builder-button]"));
  };
  // That it was saved is the shell's notice to say.
  const saved = (id: string | undefined): void => {
    setView("list");
    focusSoon((box) => (id === undefined ? pick(box, "[data-builder-button]") : pick(box, `[data-row-id="${CSS.escape(id)}"] [data-row-verb]`)));
  };

  const told = fileName !== null ? importSaid(fileName, state.importing.vm, placeWords(batch), size) : after !== null && after.at === served ? after.text : "";
  // An open name box that is awaiting its answer ("") or shows the same words takes them: they are not said twice.
  const alert = state.message !== null && state.message !== shownError && shownError !== "" ? state.message : null;

  return (
    <>
    {/* Over the whole window: outside the list, whose box measures the room for its own rules and so would hold it. */}
    {over ? (
      <div className="lib-drop" aria-hidden="true">
        <p>Drop to add</p>
      </div>
    ) : null}
    <div ref={root} className="lib" data-dropping={over ? "" : undefined}>
      <div role="status" className="op-hidden" data-import-status="">
        <span key={told}>{told}</span>
      </div>
      <div role="status" className="op-hidden" data-list-status="">
        <span key={said.n}>{said.text}</span>
      </div>
      {view === "builder" ? (
        <ProgressionBuilder onBack={toList} onSaved={saved} />
      ) : (
        <>
          <h1 tabIndex={-1} className="op-heading op-heading-36 op-heading-ruled">
            Library
          </h1>
          {notice === null ? null : (
            <p role="status" className="lib-notice">
              {notice}
            </p>
          )}
          {alert === null ? null : (
            <p role="alert" className="lib-alert">
              {alert}
            </p>
          )}
          <ImportPanel
            place={placeWords(batch)}
            size={size}
            waiting={batch.waiting.length}
            onCancelRest={cancelRest}
            onFiles={add}
            onAdded={(id, quiet) => {
              if (quiet) keep(id);
              // The note from the session says that it was added.
              setAfter(null);
              focusSoon((box) => (id === undefined ? pick(box, "[data-add-file]") : pick(box, `[data-row-id="${CSS.escape(id)}"] [data-row-verb]`)));
            }}
            onClosed={(name, failed) => {
              // A file that could not be read was not canceled: closing it says nothing.
              setAfter(failed ? null : { at: served, text: cancelledWords(name) });
              focusSoon((box) => pick(box, "[data-add-file]"));
            }}
          />
          <LibraryList onBuilder={toBuilder} onFiles={add} onShown={setShownError} say={say} />
        </>
      )}
    </div>
    </>
  );
}
