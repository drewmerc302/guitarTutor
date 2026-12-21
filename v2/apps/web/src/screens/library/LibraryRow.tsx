import { memo, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, TextField } from "../../design";
import type { LibraryRow as Row, Outcome } from "../../session";
import { dayWords, safeText } from "./text";

/** What a row can ask for. The same object for as long as the list lives. */
export interface RowActions {
  open(id: string): void;
  rename(id: string, title: string): Promise<Outcome>;
  exportItem(id: string): void;
  remove(row: Row): void;
  /** A name is being edited: a refusal is told in its box and not again above the list. */
  editing(on: boolean): void;
}

/** Longest title in an accessible name: the screen reader has no use for the rest. */
const NAME_CHARS = 60;
const TITLE_CHARS = 120;

type Mode = "closed" | "actions" | "rename";

/** Two rows say the same when everything they show is the same: a rename rebuilds every row object. */
const same = (a: { row: Row }, b: { row: Row }): boolean =>
  a.row.id === b.row.id &&
  a.row.kind === b.row.kind &&
  a.row.title === b.row.title &&
  a.row.artist === b.row.artist &&
  a.row.source === b.row.source &&
  a.row.bestBpm === b.row.bestBpm &&
  a.row.lastPlayed === b.row.lastPlayed &&
  a.row.warning === b.row.warning;

/**
 * One item. The whole row opens it; rename, export and delete are one step away,
 * behind "More". Everything it prints from the item is untrusted text: it is cleaned,
 * cut to length, and set apart from the text around it for the direction it reads in.
 */
export const LibraryRow = memo(function LibraryRow({ row, actions }: { row: Row; actions: RowActions }): ReactNode {
  const meta = useId();
  const [mode, setMode] = useState<Mode>("closed");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const wasRenaming = useRef(false);

  const title = safeText(row.title, TITLE_CHARS);
  const name = safeText(row.title, NAME_CHARS);
  const artist = row.artist === null ? "" : safeText(row.artist, TITLE_CHARS);
  const played = dayWords(row.lastPlayed);

  useEffect(() => {
    if (mode === "rename") form.current?.querySelector("input")?.focus();
    else if (wasRenaming.current) more.current?.focus();
    wasRenaming.current = mode === "rename";
  }, [mode]);

  useEffect(() => {
    if (mode !== "rename") return undefined;
    actions.editing(true);
    return () => actions.editing(false);
  }, [mode, actions]);

  const startRename = (): void => {
    setDraft(title);
    setError(null);
    setMode("rename");
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    void actions.rename(row.id, draft).then((r) => {
      if (r.ok) setMode("closed");
      else setError(r.message);
    });
  };
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    setMode("actions");
  };

  return (
    <li className="lib-row" data-kind={row.kind}>
      <button type="button" className="lib-open" aria-label={`Open ${name}`} aria-describedby={meta} onClick={() => actions.open(row.id)}>
        <span className="lib-name">
          <bdi className="lib-title">{title}</bdi>
          {artist === "" ? null : <bdi className="lib-artist">{artist}</bdi>}
        </span>
        <span className="lib-facts" id={meta}>
          <span className="lib-source">
            <bdi>{safeText(row.source, 40)}</bdi>
          </span>
          <span className="lib-best">
            {row.bestBpm === null ? null : (
              <>
                <span className="lib-fact-label">Best</span> <span className="lib-num">{row.bestBpm}</span> bpm
              </>
            )}
          </span>
          <span className={played === "" ? "lib-played lib-quiet" : "lib-played"}>{played === "" ? "Not played yet" : `Played ${played}`}</span>
          {row.warning ? (
            <span className="lib-warn" data-warning="">
              <span className="lib-warn-mark" aria-hidden="true">
                !
              </span>
              Import had warnings
            </span>
          ) : null}
        </span>
      </button>
      <Button
        ref={more}
        aria-label={`More for ${name}`}
        aria-expanded={mode !== "closed"}
        onClick={() => setMode((m) => (m === "closed" ? "actions" : "closed"))}
      >
        More
      </Button>
      {mode === "actions" ? (
        <div className="lib-extra">
          <Button aria-label={`Rename ${name}`} onClick={startRename}>
            Rename
          </Button>
          <Button aria-label={`Export ${name}`} onClick={() => actions.exportItem(row.id)}>
            Export
          </Button>
          <Button
            aria-label={`Delete ${name}`}
            onClick={() => {
              setMode("closed");
              actions.remove(row);
            }}
          >
            Delete
          </Button>
        </div>
      ) : null}
      {mode === "rename" ? (
        <form ref={form} className="lib-extra lib-rename" onSubmit={submit}>
          <TextField label="Name" value={draft} onChange={setDraft} maxLength={TITLE_CHARS} autoComplete="off" onKeyDown={keys} error={error ?? undefined} />
          <Button kind="solid" type="submit">
            Save
          </Button>
          <Button onClick={() => setMode("actions")}>Cancel</Button>
        </form>
      ) : null}
    </li>
  );
}, same);
