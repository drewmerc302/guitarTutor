import { memo, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, TextField } from "../../design";
import { safeText } from "../../design/text";
import type { LibraryRow as Row, Outcome, SongPlace } from "../../session";
import type { RowLabel } from "./labels";
import { RowPicture } from "./RowPicture";
import { RowFacts, RowName, RowWhen } from "./RowWords";
import { TypeWord } from "./TypeWord";
import { songKind } from "./itemType";

/** What a row can ask for. The same object for as long as the list lives. */
export interface RowActions {
  open(id: string): void;
  openAt(id: string, place: SongPlace): void;
  rename(id: string, title: string, artist?: string): Promise<Outcome>;
  exportItem(id: string, name: string): void;
  remove(id: string, name: string): void;
  /** The refusal shown in an open name box, `null` when there is none, and `""` while an answer is awaited: it is not said again above the list. */
  shown(error: string | null): void;
  /** Tells the player something, politely. */
  say(text: string): void;
}

const TITLE_CHARS = 120;

/** The verb says where a row goes: a song or a progression is played, an exercise is practiced, a saved view is opened (UX-10a). */
const VERBS: Record<Row["kind"], string> = { song: "Play", progression: "Practice", exercise: "Practice", lens: "Open" };

type Mode = "closed" | "actions" | "rename";

/** Two rows say the same when everything they show is the same: a rename rebuilds every row object. */
const same = (a: { row: Row; label: RowLabel }, b: { row: Row; label: RowLabel }): boolean =>
  a.label.name === b.label.name &&
  a.label.open === b.label.open &&
  a.row.id === b.row.id &&
  a.row.kind === b.row.kind &&
  a.row.title === b.row.title &&
  a.row.artist === b.row.artist &&
  a.row.source === b.row.source &&
  a.row.bestBpm === b.row.bestBpm &&
  a.row.lastPlayed === b.row.lastPlayed &&
  a.row.demo === b.row.demo &&
  a.row.added === b.row.added &&
  // The same list for as long as the sheet is the same.
  a.row.chords === b.row.chords &&
  a.row.stoppedAt === b.row.stoppedAt &&
  a.row.warning === b.row.warning &&
  JSON.stringify(a.row.bookmarks) === JSON.stringify(b.row.bookmarks) &&
  // Set once for a song and carried over as it is.
  a.row.sections === b.row.sections;

/**
 * One item, on two lines: a verb button, the title and the artist with what there is to say of it under them, and More. Rename, export and delete are one step away,
 * behind "More". The title is text, not a control. Everything it prints from the item is untrusted text: it is cleaned,
 * cut to length, and set apart from the text around it for the direction it reads in.
 */
export const LibraryRow = memo(function LibraryRow({ row, label, actions }: { row: Row; label: RowLabel; actions: RowActions }): ReactNode {
  const [mode, setMode] = useState<Mode>("closed");
  const [draft, setDraft] = useState("");
  const [by, setBy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const extra = useRef<HTMLDivElement>(null);
  /** The actions have just been closed from the inside: the focus goes back to More. */
  const back = useRef(false);

  const title = safeText(row.title, TITLE_CHARS);
  const { name } = label;
  const verb = row.sheet === true ? VERBS.exercise : VERBS[row.kind];

  useEffect(() => {
    if (mode === "rename") form.current?.querySelector("input")?.focus();
    else if (back.current) more.current?.focus();
    back.current = false;
    // On the last row they would open under the edge of the window.
    if (mode !== "closed") extra.current?.scrollIntoView({ block: "nearest" });
  }, [mode]);

  // A refusal that is shown in the box need not be said again above the list.
  useEffect(() => {
    if (mode !== "rename") return undefined;
    actions.shown(error);
    return () => actions.shown(null);
  }, [mode, error, actions]);

  const close = (): void => {
    back.current = true;
    setError(null);
    setMode("closed");
  };
  const startRename = (): void => {
    setDraft(title);
    setBy(safeText(row.artist ?? "", TITLE_CHARS));
    setError(null);
    setMode("rename");
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    // The session says it first: the box must have the word before the list does.
    actions.shown("");
    void actions.rename(row.id, draft, row.kind === "song" ? by : undefined).then((r) => {
      if (r.ok) close();
      else {
        // The box's own note is told when it changes; the same refusal again changes nothing in it, so it is told here.
        if (r.message === error) actions.say(r.message);
        setError(r.message);
      }
    });
  };
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || mode === "closed") return;
    e.stopPropagation();
    close();
  };

  return (
    <li className="lib-row" data-kind={row.kind} data-row-id={row.id}>
      {row.kind === "song" ? (
        <button type="button" className="op-button op-command lib-open-song" data-control="command" data-row-verb="" aria-label={`${verb} ${label.open}`} onClick={() => actions.open(row.id)}>
          <RowPicture of={songKind(row)} />
          <span>{verb}</span>
        </button>
      ) : (
        <Button data-row-verb="" aria-label={`${verb} ${label.open}`} onClick={() => actions.open(row.id)}>
          {verb}
        </Button>
      )}
      <div className="lib-name">
        <RowName row={row} />
        <RowFacts row={row} song={label.open} openAt={(place) => actions.openAt(row.id, place)} />
      </div>
      <TypeWord row={row} />
      <RowWhen row={row} />
      <Button
        ref={more}
        aria-label={`More for ${name}`}
        aria-expanded={mode !== "closed"}
        onKeyDown={escape}
        onClick={() => {
          back.current = false;
          setMode((m) => (m === "closed" ? "actions" : "closed"));
        }}
      >
        More
      </Button>
      {mode === "actions" ? (
        <div ref={extra} className="lib-extra">
          <Button aria-label={`Rename ${name}`} onKeyDown={escape} onClick={startRename}>
            Rename
          </Button>
          <Button aria-label={`Export ${name}`} onKeyDown={escape} onClick={() => actions.exportItem(row.id, name)}>
            Export
          </Button>
          <Button aria-label={`Delete ${name}`} onKeyDown={escape} onClick={() => actions.remove(row.id, name)}>
            Delete
          </Button>
        </div>
      ) : null}
      {mode === "rename" ? (
        <form ref={form} className="lib-extra lib-rename" aria-label={`Rename ${name}`} onSubmit={submit}>
          <TextField label="Name" value={draft} onChange={setDraft} maxLength={TITLE_CHARS} autoComplete="off" onKeyDown={escape} error={error ?? undefined} />
          {row.kind === "song" ? <TextField label="Artist" value={by} onChange={setBy} maxLength={TITLE_CHARS} autoComplete="off" onKeyDown={escape} /> : null}
          <Button type="submit" onKeyDown={escape}>
            Save
          </Button>
          <Button onKeyDown={escape} onClick={close}>
            Cancel
          </Button>
        </form>
      ) : null}
    </li>
  );
}, same);
