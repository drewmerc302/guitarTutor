import { memo, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, Glyph, TextField } from "../../design";
import { safeText } from "../../design/text";
import type { LibraryRow as Row, Outcome, SongPlace } from "../../session";
import type { RowLabel } from "./labels";
import { RowPicture } from "./RowPicture";
import { RowFacts, RowName, RowWhen } from "./RowWords";
import { TypeWord } from "./TypeWord";
import { RowLists } from "./SongLists";
import { songKind } from "./itemType";

/** What a row can ask for. The same object for as long as the list lives. */
export interface RowActions {
  open(id: string): void;
  openAt(id: string, place: SongPlace): void;
  /** The versions of one song are renamed and deleted together. */
  rename(ids: readonly string[], title: string, artist?: string): Promise<Outcome>;
  exportItem(id: string, name: string): void;
  remove(ids: readonly string[], name: string): void;
  /** The refusal shown in an open name box, `null` when there is none, and `""` while an answer is awaited: it is not said again above the list. */
  shown(error: string | null): void;
  /** Tells the player something, politely. */
  say(text: string): void;
}

const TITLE_CHARS = 120;

/** The verb says where a row goes: a song or a progression is played, an exercise is practiced, a saved view is opened (UX-10a). */
const VERBS: Record<Row["kind"], string> = { song: "Play", progression: "Practice", exercise: "Practice", lens: "Open" };

type Mode = "closed" | "actions" | "rename";

interface LibraryRowProps {
  /** The item, or of a song with several versions the one that opens. */
  row: Row;
  label: RowLabel;
  actions: RowActions;
  /** Every version of the song, `row` the first of them. */
  versions?: readonly Row[];
  /** The names of the player's lists the song is in. */
  lists?: string;
  /** This is one of the versions of a song, in the row of that song. */
  version?: boolean;
}

/** Two items say the same when everything their rows show is the same: a rename rebuilds every row object. */
const sameItem = (a: Row, b: Row): boolean =>
  a === b ||
  (a.id === b.id &&
    a.kind === b.kind &&
    a.title === b.title &&
    a.artist === b.artist &&
    a.source === b.source &&
    a.file === b.file &&
    a.bestBpm === b.bestBpm &&
    a.lastPlayed === b.lastPlayed &&
    a.demo === b.demo &&
    a.silent === b.silent &&
    a.added === b.added &&
    // The same list for as long as the sheet is the same, and so are the facts of something saved.
    a.chords === b.chords &&
    a.tempo === b.tempo &&
    a.frets === b.frets &&
    a.changes === b.changes &&
    a.stoppedAt === b.stoppedAt &&
    a.warning === b.warning &&
    a.broken === b.broken &&
    JSON.stringify(a.bookmarks) === JSON.stringify(b.bookmarks) &&
    // Set once for a song and carried over as it is.
    a.sections === b.sections);

const NO_VERSIONS: readonly Row[] = [];
const same = (a: LibraryRowProps, b: LibraryRowProps): boolean => {
  const [mine, others] = [a.versions ?? NO_VERSIONS, b.versions ?? NO_VERSIONS];
  return (
    a.label.name === b.label.name &&
    a.label.open === b.label.open &&
    a.lists === b.lists &&
    sameItem(a.row, b.row) &&
    mine.length === others.length &&
    mine.every((v, i) => sameItem(v, others[i] ?? a.row))
  );
};

/**
 * One item, on two lines: a verb button, the title and the artist with what there is to say of it under them, and More. Rename, export and delete are one step away,
 * behind "More". The title is text, not a control. Everything it prints from the item is untrusted text: it is cleaned,
 * cut to length, and set apart from the text around it for the direction it reads in. The versions of a song unfold under it,
 * each a row of its own, smaller and called by its file.
 */
export const LibraryRow = memo(function LibraryRow({ row, label, actions, versions = NO_VERSIONS, lists, version = false }: LibraryRowProps): ReactNode {
  const [mode, setMode] = useState<Mode>("closed");
  const [draft, setDraft] = useState("");
  const [by, setBy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const several = versions.length > 1;
  const ids = several ? versions.map((v) => v.id) : [row.id];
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
    void actions.rename(ids, draft, row.kind === "song" ? by : undefined).then((r) => {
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

  const many = `${String(versions.length)} versions`;
  const all = versions.length === 2 ? "both versions" : `all ${many}`;
  const fold = several ? (
    <button type="button" className="op-link lib-fold" data-control="link" data-row="" aria-label={`${many} of ${label.open}`} aria-expanded={unfolded} onClick={() => setUnfolded((u) => !u)}>
      <span className="op-link-text">{many}</span>
      <Glyph name="arrow-down" />
    </button>
  ) : undefined;
  // The day the last of them came: the song stands at that place among the newest.
  const added = versions.reduce((last, v) => ((v.added ?? "") > (last ?? "") ? v.added : last), row.added);

  return (
    <li className={version ? "lib-row lib-version" : "lib-row"} data-kind={row.kind} data-row-id={version ? undefined : row.id} data-version-id={version ? row.id : undefined} data-versions={several ? ids.join(" ") : undefined}>
      {row.kind === "song" && !version ? (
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
        <RowName row={row} version={version} />
        <RowFacts row={row} song={label.open} first={fold} lists={lists} openAt={(place) => actions.openAt(row.id, place)} />
      </div>
      <TypeWord row={row} />
      <RowWhen row={added === row.added ? row : { ...row, added }} />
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
          {several ? null : (
            <Button aria-label={`Export ${name}`} onKeyDown={escape} onClick={() => actions.exportItem(row.id, name)}>
              Export
            </Button>
          )}
          <Button aria-label={several ? `Delete ${all} of ${name}` : `Delete ${name}`} onKeyDown={escape} onClick={() => actions.remove(ids, name)}>
            {several ? `Delete ${all}` : "Delete"}
          </Button>
          {row.kind === "song" && !version ? <RowLists row={row} name={name} onKeyDown={escape} /> : null}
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
      {several && unfolded ? (
        <ul className="lib-versions" aria-label={`Versions of ${label.open}`}>
          {versions.map((v, i) => {
            const which = `version ${String(i + 1)} of ${String(versions.length)}`;
            return <LibraryRow key={v.id} row={v} label={{ name: `${name}, ${which}`, open: `${label.open}, ${which}` }} actions={actions} version />;
          })}
        </ul>
      ) : null}
    </li>
  );
}, same);
