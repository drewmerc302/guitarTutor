import { memo, useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Button, Glyph, TextField } from "../../design";
import { loopBarsWords } from "../../parts/ribbonLayout";
import { safeText } from "../../design/text";
import type { LibraryRow as Row, Outcome, RowBookmark, SongPlace, SongSection } from "../../session";
import type { RowLabel } from "./labels";
import { dateWords } from "../../design/dates";
import { RowPicture } from "./RowPicture";
import { TypeWord } from "./TypeWord";
import { songKind } from "./itemType";

/** What a row can ask for. The same object for as long as the list lives. */
export interface RowActions {
  open(id: string): void;
  openAt(id: string, place: SongPlace): void;
  rename(id: string, title: string): Promise<Outcome>;
  exportItem(id: string, name: string): void;
  remove(id: string, name: string): void;
  /** The refusal shown in an open name box, `null` when there is none, and `""` while an answer is awaited: it is not said again above the list. */
  shown(error: string | null): void;
  /** Tells the player something, politely. */
  say(text: string): void;
}

const TITLE_CHARS = 120;
/** How many bookmarks a row shows before "more". */
const MARKS_SHOWN = 6;
/** How many chords of a chord sheet its row names. */
const CHORDS_SHOWN = 8;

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

/** A song's bookmarks, each a button that opens the song there, and its sections, each a button too. `song` is what the row's buttons call it. */
function Marks({ id, song, marks, sections, actions }: { id: string; song: string; marks: readonly RowBookmark[]; sections: readonly SongSection[]; actions: RowActions }): ReactNode {
  const [all, setAll] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // "More" goes with its press: the first of those it showed has the focus.
  useEffect(() => {
    if (all) box.current?.querySelectorAll("button")[MARKS_SHOWN]?.focus();
  }, [all]);
  const rest = marks.length - MARKS_SHOWN;
  return (
    <div ref={box} className="lib-marks">
      {(all ? marks : marks.slice(0, MARKS_SHOWN)).map((m) => {
        const name = safeText(m.name, 60);
        const bars = loopBarsWords(m.bar, Math.max(m.bar, m.loop?.to ?? m.bar));
        return (
          <Button key={m.id} aria-label={`Open ${song} at ${name}, ${bars}`} onClick={() => actions.openAt(id, m)}>
            <Glyph name="bookmark" className="lib-mark-flag" />
            <bdi>{name}</bdi>
            <span className="lib-mark-where">{m.track === null ? bars : `${bars}, ${safeText(m.track, 60)}`}</span>
          </Button>
        );
      })}
      {rest > 0 && !all ? <Button onClick={() => setAll(true)}>{`${String(rest)} more`}</Button> : null}
      {sections.length === 0 ? null : (
        <ul className="lib-sections" aria-label={`Sections of ${song}`}>
          {sections.map((s) => {
            const name = safeText(s.name, 60);
            return (
              <li key={s.bar}>
                <Button aria-label={`Open ${song} at ${name}, bar ${String(s.bar)}`} onClick={() => actions.openAt(id, { bar: s.bar })}>
                  <bdi>{name}</bdi>
                  <span className="lib-mark-where">{s.bar}</span>
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * One item: a verb button, the title with one line under it, and More. Rename, export and delete are one step away,
 * behind "More". The title is text, not a control. Everything it prints from the item is untrusted text: it is cleaned,
 * cut to length, and set apart from the text around it for the direction it reads in.
 */
export const LibraryRow = memo(function LibraryRow({ row, label, actions }: { row: Row; label: RowLabel; actions: RowActions }): ReactNode {
  const [mode, setMode] = useState<Mode>("closed");
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const extra = useRef<HTMLDivElement>(null);
  /** The actions have just been closed from the inside: the focus goes back to More. */
  const back = useRef(false);

  const title = safeText(row.title, TITLE_CHARS);
  const artist = row.artist === null ? "" : safeText(row.artist, TITLE_CHARS);
  const played = dateWords(row.lastPlayed);
  // The demo songs came with the app: the day of that says nothing.
  const added = row.demo === true ? "" : dateWords(row.added ?? null);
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
    setError(null);
    setMode("rename");
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    // The session says it first: the box must have the word before the list does.
    actions.shown("");
    void actions.rename(row.id, draft).then((r) => {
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
        <bdi className="lib-title">{title}</bdi>
        {artist === "" ? null : <bdi className="lib-artist">{artist}</bdi>}
        <span className="lib-line-under">
          {row.bestBpm === null ? null : (
            <span className="lib-best">
              <span className="lib-fact-label">Best</span> <span className="lib-num">{row.bestBpm}</span> bpm
            </span>
          )}
          {row.stoppedAt === undefined ? null : <span className="lib-stopped">{`Stopped at bar ${String(row.stoppedAt)}`}</span>}
          {row.chords === undefined ? null : (
            <span className="lib-chords">
              <span className="lib-fact-label">Chords</span> <bdi>{row.chords.slice(0, CHORDS_SHOWN).map((c) => safeText(c, 12)).join(" ")}</bdi>
              {row.chords.length > CHORDS_SHOWN ? ` and ${String(row.chords.length - CHORDS_SHOWN)} more` : null}
            </span>
          )}
          {row.warning ? (
            <span className="lib-warn" data-warning="">
              <span className="lib-warn-mark" aria-hidden="true">
                !
              </span>
              Import had warnings
            </span>
          ) : null}
        </span>
        {row.bookmarks === undefined && row.sections === undefined ? null : <Marks id={row.id} song={label.open} marks={row.bookmarks ?? []} sections={row.sections ?? []} actions={actions} />}
      </div>
      <TypeWord row={row} />
      <span className="lib-when">
        <span className={played === "" ? "lib-played lib-quiet" : "lib-played"}>{played === "" ? "Not played yet" : `Played ${played}`}</span>
        {added === "" ? null : <span className="lib-added">{`Added ${added}`}</span>}
      </span>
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
