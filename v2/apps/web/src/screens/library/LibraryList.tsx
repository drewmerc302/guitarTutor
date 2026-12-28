import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PickRow } from "./PickRow";
import { chosenIn, deleteWords, NONE as NO_SELECTION, rangeTo, selectAll, selectedWords, toggle, type Selection } from "./select";
import { Button, LinkButton, SearchField, Tabs } from "../../design";
import { safeText } from "../../design/text";
import { Example } from "../../parts";
import { useCommands, useLibrary, type ItemKind } from "../../session";
import { ChooseFiles, ChooseFolder } from "./ChooseFiles";
import { LibraryRow, type RowActions } from "./LibraryRow";
import { pick, useFocusSoon } from "./focus";
import { rowLabels } from "./labels";

type KindTab = "all" | ItemKind;

const KINDS: readonly { id: KindTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "song", label: "Songs" },
  { id: "progression", label: "Progressions" },
  { id: "exercise", label: "Exercises" },
  { id: "lens", label: "Saved views" },
];

/** What an empty kind says, and where to go from there. */
const NONE: Record<ItemKind, { line: string; go?: { label: string; screen: "explore" | "practice" } }> = {
  song: { line: "No songs yet." },
  progression: { line: "No progressions yet." },
  exercise: { line: "No exercises yet. Save one from Practice.", go: { label: "Go to Practice", screen: "practice" } },
  lens: { line: "Save a view from Explore and it appears here.", go: { label: "Go to Explore", screen: "explore" } },
};

/** A faded list of three rows, for the empty Library: what it looks like once it holds something. */
function ListExample(): ReactNode {
  const rows: readonly [string, string, string][] = [
    ["Song title", "Guitar Pro", "Played 2026-12-20, stopped at bar 9"],
    ["A progression", "Progression", "Played 2026-12-18"],
    ["An exercise", "Exercise", "Not played yet"],
  ];
  return (
    <Example of="the Library">
      {rows.map(([title, what, when]) => (
        <div key={title} className="op-example-row">
          <span className="op-example-title">{title}</span>
          <span className="op-example-fact">{what}</span>
          <span className="op-example-fact">{when}</span>
        </div>
      ))}
    </Example>
  );
}

/** A faded saved view, for the Saved views that are none. */
function ViewExample(): ReactNode {
  return (
    <Example of="a saved view">
      <div className="op-example-row">
        <span className="op-example-title">Morning box</span>
        <span className="op-example-fact">Saved view</span>
        <span className="op-example-fact">A minor pentatonic, box 1</span>
      </div>
    </Example>
  );
}

/** How many deleted items can be put back: what the session keeps. */
const REMOVED_KEPT = 10;

/** How long the typing has to pause before the number of matches is said, ms. */
const PAUSE_MS = 600;

const resultsWords = (n: number): string => (n === 0 ? "No results" : `${String(n)} result${n === 1 ? "" : "s"}`);

export interface LibraryListProps {
  onBuilder(): void;
  onFiles(files: readonly File[]): void;
  /** A folder chosen in the folder dialog. */
  onFolder(files: readonly File[]): void;
  /** The refusal an open name box shows, so that it is not said twice. */
  onShown(error: string | null): void;
  /** Tells the player something, politely. */
  say(text: string): void;
}

/**
 * The items of the library by kind, with a search. An empty library is one line, the
 * drop zone and its button. A delete is made at once; what was deleted since the page
 * opened stays in a list of its own, each with an Undo.
 */
export function LibraryList({ onBuilder, onFiles, onFolder, onShown, say }: LibraryListProps): ReactNode {
  const { state, commands } = useLibrary();
  const { shell, play } = useCommands();
  const box = useRef<HTMLDivElement>(null);
  const focusSoon = useFocusSoon(box);

  const { rows, removed } = state;

  // Select mode (UX-13d): what is chosen counts only while it is shown.
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<Selection>(NO_SELECTION);
  const shownIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const chosen = useMemo(() => chosenIn(sel, shownIds), [sel, shownIds]);
  const leave = (): void => {
    setSelecting(false);
    setSel(NO_SELECTION);
    focusSoon((root) => pick(root, "[data-select]"));
  };
  const leaveLatest = useRef(leave);
  useEffect(() => {
    leaveLatest.current = leave;
  });
  useEffect(() => {
    if (!selecting) return undefined;
    const escape = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      leaveLatest.current();
    };
    // The capture phase, and the key goes no further: the note that is up keeps its Undo, and the key is not the note's.
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [selecting]);
  // The count is told as it changes.
  const count = chosen.length;
  useEffect(() => {
    if (selecting) say(selectedWords(count));
  }, [selecting, count, say]);
  const pickRow = (id: string, range: boolean): void => setSel((s) => (range ? rangeTo(s, id, shownIds) : toggle(s, id)));
  const deleteChosen = (): void => {
    void commands.deleteItems(chosen).then((r) => {
      if (!r.ok) return say(r.message);
      say(`Deleted ${String(chosen.length)} item${chosen.length === 1 ? "" : "s"}.`);
      setSelecting(false);
      setSel(NO_SELECTION);
      focusSoon((root) => pick(root, `[data-undo="${CSS.escape(r.id ?? "")}"] button`) ?? pick(root, "[data-select]"));
    });
  };
  const labels = useMemo(() => rowLabels(rows), [rows]);
  const removedLabels = useMemo(() => rowLabels(removed), [removed]);
  const shown = useRef(rows.length);
  useEffect(() => {
    shown.current = rows.length;
  });

  // How many items match, once the search or the kind has changed and stayed so for a moment.
  const key = `${state.kind ?? "all"}|${state.search}`;
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const before = lastKey.current;
    lastKey.current = key;
    if (before === null || before === key) return undefined;
    const timer = setTimeout(() => say(resultsWords(shown.current)), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [key, say]);

  const actions = useMemo<RowActions>(
    () => ({
      open: (id) => void commands.openItem(id),
      openAt: (id, mark) => void play.openAt(id, mark),
      rename: (id, title) => commands.renameItem(id, title),
      exportItem(id, name) {
        void commands.exportItem(id).then((r) => say(r.ok ? `Exported \u201c${name}\u201d.` : r.message));
      },
      remove(id, name) {
        void commands.deleteItem(id).then((r) => {
          if (!r.ok) return say(r.message);
          say(`Deleted \u201c${name}\u201d.`);
          // The row it was in is gone: its Undo is the next thing it needs.
          focusSoon((root) => pick(root, `[data-undo="${CSS.escape(id)}"] button`));
        });
      },
      shown: onShown,
      say,
    }),
    [commands, play, say, focusSoon, onShown],
  );

  const restore = (id: string, name: string): void => {
    void commands.restoreItem(id).then((r) => {
      if (!r.ok) return say(r.message);
      say(`Put back \u201c${name}\u201d.`);
      focusSoon((root) => pick(root, `[data-row-id="${CSS.escape(id)}"] [data-row-verb]`) ?? pick(root, "input[type=search]") ?? pick(root, "[data-add-file]"));
    });
  };

  const undo =
    removed.length === 0 ? null : (
      <>
      <ul className="lib-removed" aria-label="Deleted items">
        {removed.map((row) => {
          const name = removedLabels.get(row.id)?.name ?? "";
          return (
            <li key={row.id} data-undo={row.id}>
              <span className="lib-removed-name">
                Deleted <bdi>{safeText(row.title, 60)}</bdi>
              </span>
              <Button aria-label={`Undo deleting ${name}`} onClick={() => restore(row.id, name)}>
                Undo
              </Button>
            </li>
          );
        })}
      </ul>
      {removed.length >= REMOVED_KEPT ? <p className="lib-line lib-limit">{`The last ${String(REMOVED_KEPT)} deleted items can be put back.`}</p> : null}
      </>
    );

  const total = state.total;
  const search = safeText(state.search, 40);
  let body: ReactNode;
  if (state.status === "loading") body = <p className="lib-quiet">Reading the library.</p>;
  else if (total === 0) {
    body = (
      <>
        {undo}
        <div className="lib-empty">
          <div className="lib-empty-text">
            <p className="lib-line">Songs, progressions, exercises and saved views live here.</p>
            <p className="lib-quiet">Drop a Guitar Pro, MusicXML, alphaTex or PDF file here, or choose one.</p>
            <div className="lib-empty-actions">
              <ChooseFiles label="Add a file" large onFiles={onFiles} />
              <ChooseFolder onFiles={onFolder} />
              <Button large onClick={() => void commands.bringBackDemo().then((r) => say(r.ok ? "The demo piece is back." : r.message))}>
                Bring back the demo piece
              </Button>
            </div>
          </div>
          <ListExample />
        </div>
      </>
    );
  } else {
    let list: ReactNode;
    if (rows.length > 0) {
      list = (
        <ul className="lib-list" aria-label="Library items">
          {rows.map((row) =>
            selecting ? (
              <PickRow key={row.id} row={row} chosen={sel.ids.has(row.id)} onPick={pickRow} />
            ) : (
              <LibraryRow key={row.id} row={row} label={labels.get(row.id) ?? { name: row.title, open: row.title }} actions={actions} />
            ),
          )}
        </ul>
      );
    } else if (search !== "") {
      // The search box has the one button that empties it.
      list = (
        <div className="lib-none">
          <p className="lib-line">Nothing matches {`\u201c${search}\u201d`}.</p>
          <Button
            onClick={() => {
              commands.setSearch("");
              // The button goes with the message: the focus is where the search is typed.
              focusSoon((root) => pick(root, 'input[type="search"]'));
            }}
          >
            Clear the search
          </Button>
          {state.closest.length === 0 ? null : (
            <div className="lib-closest">
              <p className="lib-fact-label">Closest names</p>
              <ul>
                {state.closest.map((c) => (
                  <li key={c.id}>
                    <LinkButton
                      onClick={() => {
                        commands.setSearch(c.title);
                        // The name goes with the message: the focus is on the first thing it found.
                        focusSoon((root) => pick(root, ".lib-list [data-row-verb]"));
                      }}
                    >{safeText(c.title, 60)}
                    </LinkButton>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    } else {
      const none = state.kind === null ? undefined : NONE[state.kind];
      const go = none?.go;
      list = (
        <div className="lib-none">
          <p className="lib-line">{none?.line ?? "Nothing here."}</p>
          {go === undefined ? null : <Button onClick={() => shell.openScreen(go.screen)}>{go.label}</Button>}
          {state.kind === "lens" ? <ViewExample /> : null}
        </div>
      );
    }
    body = (
      <>
        <div className="lib-bar">
          <SearchField label="Search" value={state.search} maxLength={80} autoComplete="off" spellCheck={false} onChange={commands.setSearch} />
          {selecting ? (
            <div className="lib-buttons">
              <Button data-select-all="" onClick={() => setSel(selectAll(sel, shownIds))}>Select all</Button>
              <span className="lib-count">{selectedWords(count)}</span>
              {count > 0 ? <Button onClick={deleteChosen}>{deleteWords(count)}</Button> : null}
              <Button onClick={leave}>Done</Button>
            </div>
          ) : (
            <div className="lib-buttons">
              <ChooseFiles label="Add a file" onFiles={onFiles} />
              <ChooseFolder onFiles={onFolder} />
              <Button
                data-select=""
                onClick={() => {
                  setSelecting(true);
                  focusSoon((root) => pick(root, "[data-select-all]"));
                }}
              >
                Select
              </Button>
              <Button data-builder-button="" onClick={onBuilder}>
                Progression builder
              </Button>
            </div>
          )}
        </div>
        <p className="lib-strip">Drop a file anywhere on this page to add it.</p>
        <Tabs label="Show" tabs={KINDS} value={state.kind ?? "all"} onChange={(id) => commands.setKind(id === "all" ? null : id)}>
          {undo}
          {list}
        </Tabs>
      </>
    );
  }

  return (
    <div ref={box} className="lib-contents">
      {state.status === "ready" && total === 0 ? (
        <div className="lib-bar lib-bar-end">
          <Button data-builder-button="" onClick={onBuilder}>
            Progression builder
          </Button>
        </div>
      ) : null}
      {body}
    </div>
  );
}
