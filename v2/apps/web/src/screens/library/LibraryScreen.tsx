import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { safeText } from "../../design/text";
import { useLibrary, useShell } from "../../session";
import { ImportPanel } from "./ImportPanel";
import { LibraryList } from "./LibraryList";
import { ProgressionBuilder } from "./ProgressionBuilder";
import { usePageDrop } from "./drop";
import { pick, useFocusSoon } from "./focus";
import { enqueue, finishOne, NO_BATCH, placeWords, takeNext, type Batch } from "./queue";
import { addedWords, cancelledWords, importSaid } from "./report";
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
  /** What became of the last file that is no longer in hand. */
  const [after, setAfter] = useState("");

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

  const toBuilder = (): void => {
    setView("builder");
    focusSoon((box) => pick(box, "h1"));
  };
  const toList = (): void => {
    setView("list");
    focusSoon((box) => pick(box, "[data-builder-button]"));
  };
  const saved = (id: string | undefined, typed: string): void => {
    setView("list");
    const name = safeText(typed.trim(), 60);
    if (name !== "") say(`Saved \u201c${name}\u201d.`);
    focusSoon((box) => {
      const open = id === undefined ? null : pick(box, `[data-row-id="${CSS.escape(id)}"] .lib-open`);
      if (open === null) return null;
      if (name === "") say(`Saved \u201c${open.closest("li")?.querySelector(".lib-title")?.textContent ?? ""}\u201d.`);
      return open;
    });
  };

  const told = fileName === null ? after : importSaid(fileName, state.importing.vm, placeWords(batch), size);
  // An open name box that is awaiting its answer ("") or shows the same words takes them: they are not said twice.
  const alert = state.message !== null && state.message !== shownError && shownError !== "" ? state.message : null;

  return (
    <div ref={root} className="lib" data-dropping={over ? "" : undefined}>
      {over ? (
        <div className="lib-drop" aria-hidden="true">
          <p>Drop to add</p>
        </div>
      ) : null}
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
            onAdded={(name, id) => {
              setAfter(addedWords(name));
              focusSoon((box) => (id === undefined ? pick(box, "[data-add-file]") : pick(box, `[data-row-id="${CSS.escape(id)}"] .lib-open`)));
            }}
            onClosed={(name) => {
              setAfter(cancelledWords(name));
              focusSoon((box) => pick(box, "[data-add-file]"));
            }}
          />
          <LibraryList onBuilder={toBuilder} onFiles={add} onShown={setShownError} say={say} />
        </>
      )}
    </div>
  );
}
