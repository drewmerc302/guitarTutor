import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, SearchField, Tabs } from "../../design";
import { useCommands, useLibrary, type ItemKind, type LibraryRow as Row } from "../../session";
import { ChooseFiles } from "./ChooseFiles";
import { LibraryRow, type RowActions } from "./LibraryRow";
import { safeText } from "./text";

/** How long a deleted item can be had back, ms. After that it is gone, with its file and practice figures. */
export const UNDO_MS = 6000;

type KindTab = "all" | ItemKind;

const KINDS: readonly { id: KindTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "song", label: "Songs" },
  { id: "progression", label: "Progressions" },
  { id: "exercise", label: "Exercises" },
  { id: "lens", label: "Lenses" },
];

/** What an empty kind says, and where to go from there. */
const NONE: Record<ItemKind, { line: string; go?: { label: string; screen: "explore" | "practice" } }> = {
  song: { line: "No songs yet." },
  progression: { line: "No progressions yet." },
  exercise: { line: "No exercises yet. Save one from Practice.", go: { label: "Go to Practice", screen: "practice" } },
  lens: { line: "No lenses yet. Save one from Explore.", go: { label: "Go to Explore", screen: "explore" } },
};

export interface LibraryListProps {
  onBuilder(): void;
  onFiles(files: readonly File[]): void;
  /** Names being edited, so that the screen does not say twice what is wrong with one. */
  onEditing(on: boolean): void;
}

/**
 * The items of the library by kind, with a search. An empty library is one line, the
 * drop zone and its button. A delete is made after a few seconds, so that it can be undone.
 */
export function LibraryList({ onBuilder, onFiles, onEditing }: LibraryListProps): ReactNode {
  const { state, commands } = useLibrary();
  const { shell } = useCommands();
  const [pending, setPending] = useState<readonly { id: string; title: string }[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const hidden = new Set(pending.map((p) => p.id));
  const rows = state.rows.filter((r) => !hidden.has(r.id));
  const total = Math.max(0, state.total - pending.length);
  const last = pending[pending.length - 1];

  // Anything deleted and not taken back is deleted when the player leaves.
  useEffect(() => {
    const waiting = timers.current;
    return () => {
      for (const [id, timer] of waiting) {
        clearTimeout(timer);
        void commands.deleteItem(id);
      }
      waiting.clear();
    };
  }, [commands]);

  const actions = useMemo<RowActions>(() => {
    const commit = (id: string): void => {
      timers.current.delete(id);
      // Both changes land in one drawing, so the row does not flash back between them.
      void commands.deleteItem(id);
      setPending((p) => p.filter((x) => x.id !== id));
    };
    return {
      open: (id) => void commands.openItem(id),
      rename: (id, title) => commands.renameItem(id, title),
      exportItem: (id) => void commands.exportItem(id),
      editing: onEditing,
      remove(row: Row) {
        setPending((p) => [...p, { id: row.id, title: safeText(row.title, 40) }]);
        timers.current.set(
          row.id,
          setTimeout(() => commit(row.id), UNDO_MS),
        );
      },
    };
  }, [commands, onEditing]);

  const undo = (id: string): void => {
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setPending((p) => p.filter((x) => x.id !== id));
  };

  const search = safeText(state.search, 40);
  let body: ReactNode;
  if (state.status === "loading") body = <p className="lib-quiet">Reading the library.</p>;
  else if (total === 0) {
    body = (
      <div className="lib-empty">
        <p className="lib-line">Drop a Guitar Pro, MusicXML or alphaTex file here, or choose one.</p>
        <ChooseFiles label="Choose a file" kind="solid" large onFiles={onFiles} />
      </div>
    );
  } else {
    let list: ReactNode;
    if (rows.length > 0) {
      list = (
        <ul className="lib-list" aria-label="Library items">
          {rows.map((row) => (
            <LibraryRow key={row.id} row={row} actions={actions} />
          ))}
        </ul>
      );
    } else if (search !== "") {
      list = (
        <div className="lib-none">
          <p className="lib-line">Nothing matches {`\u201c${search}\u201d`}.</p>
          <Button onClick={() => commands.setSearch("")}>Clear search</Button>
        </div>
      );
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
            <Button onClick={onBuilder}>Progression builder</Button>
          </div>
        </div>
        <Tabs label="Show" tabs={KINDS} value={state.kind ?? "all"} onChange={(id) => commands.setKind(id === "all" ? null : id)}>
          {list}
        </Tabs>
      </>
    );
  }

  return (
    <>
      {state.status === "ready" && total === 0 ? (
        <div className="lib-bar lib-bar-end">
          <Button onClick={onBuilder}>Progression builder</Button>
        </div>
      ) : null}
      <div role="status" className="lib-undo">
        {last === undefined ? null : (
          <>
            <span>Deleted {`\u201c${last.title}\u201d`}.</span>
            <Button onClick={() => undo(last.id)}>Undo</Button>
          </>
        )}
      </div>
      {body}
    </>
  );
}
