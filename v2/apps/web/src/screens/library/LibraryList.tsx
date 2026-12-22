import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Button, SearchField, Tabs } from "../../design";
import { safeText } from "../../design/text";
import { useCommands, useLibrary, type ItemKind } from "../../session";
import { ChooseFiles } from "./ChooseFiles";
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
  lens: { line: "No saved views yet. Save one from Explore.", go: { label: "Go to Explore", screen: "explore" } },
};

/** How many deleted items can be put back: what the session keeps. */
const REMOVED_KEPT = 10;

/** How long the typing has to pause before the number of matches is said, ms. */
const PAUSE_MS = 600;

const resultsWords = (n: number): string => (n === 0 ? "No results" : `${String(n)} result${n === 1 ? "" : "s"}`);

export interface LibraryListProps {
  onBuilder(): void;
  onFiles(files: readonly File[]): void;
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
export function LibraryList({ onBuilder, onFiles, onShown, say }: LibraryListProps): ReactNode {
  const { state, commands } = useLibrary();
  const { shell } = useCommands();
  const box = useRef<HTMLDivElement>(null);
  const focusSoon = useFocusSoon(box);

  const { rows, removed } = state;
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
    [commands, say, focusSoon, onShown],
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
          <p className="lib-line">Drop a Guitar Pro, MusicXML, alphaTex or PDF file here, or choose one.</p>
          <ChooseFiles label="Add a file" large onFiles={onFiles} />
        </div>
      </>
    );
  } else {
    let list: ReactNode;
    if (rows.length > 0) {
      list = (
        <ul className="lib-list" aria-label="Library items">
          {rows.map((row) => (
            <LibraryRow key={row.id} row={row} label={labels.get(row.id) ?? { name: row.title, open: row.title }} actions={actions} />
          ))}
        </ul>
      );
    } else if (search !== "") {
      // The search box has the one button that empties it.
      list = <p className="lib-line">Nothing matches {`\u201c${search}\u201d`}.</p>;
    } else {
      const none = state.kind === null ? undefined : NONE[state.kind];
      const go = none?.go;
      list = (
        <div className="lib-none">
          <p className="lib-line">{none?.line ?? "Nothing here."}</p>
          {go === undefined ? null : <Button onClick={() => shell.openScreen(go.screen)}>{go.label}</Button>}
        </div>
      );
    }
    body = (
      <>
        <div className="lib-bar">
          <SearchField label="Search" value={state.search} maxLength={80} autoComplete="off" spellCheck={false} onChange={commands.setSearch} />
          <div className="lib-buttons">
            <ChooseFiles label="Add a file" onFiles={onFiles} />
            <Button data-builder-button="" onClick={onBuilder}>
              Progression builder
            </Button>
          </div>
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
