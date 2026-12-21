import { useId, useRef, useState, type ReactNode } from "react";
import { Button, Heading } from "../../design";
import { safeText } from "../../design/text";
import { useLibrary, type LibraryRow } from "../../session";

/** Longest title or artist on a row, characters; a longer one wraps, it is cut only here. */
const TITLE_CHARS = 80;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** A day written for reading ("20 Dec 2026"); empty when `iso` is not a day. */
function dayWords(iso: string | null): string {
  const found = iso === null ? null : /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = found === null ? undefined : MONTHS[Number(found[2]) - 1];
  return found === null || month === undefined ? "" : `${String(Number(found[3]))} ${month} ${found[1] ?? ""}`;
}

/** The one played last first, then the newest added: the session lists them newest added first, and the sort keeps that order among days that are the same. */
function byPlayed(rows: readonly LibraryRow[]): LibraryRow[] {
  return [...rows].sort((a, b) => (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? ""));
}

function Row({ row, open }: { row: LibraryRow; open: (id: string) => void }): ReactNode {
  const facts = useId();
  const title = safeText(row.title, TITLE_CHARS);
  const artist = row.artist === null ? "" : safeText(row.artist, TITLE_CHARS);
  const played = dayWords(row.lastPlayed);
  return (
    <li>
      <button type="button" className="play-pick-open" aria-label={`Open ${title}${artist === "" ? "" : `, ${artist}`}`} aria-describedby={facts} onClick={() => open(row.id)}>
        <span className="play-pick-name">
          <bdi className="play-pick-title">{title}</bdi>
          {artist === "" ? null : <bdi className="play-pick-artist">{artist}</bdi>}
        </span>
        <span className="play-pick-facts" id={facts}>
          <bdi>{safeText(row.source, 40)}</bdi>
          <span className={played === "" ? "play-pick-quiet" : undefined}>{played === "" ? "Not played yet" : `Played ${played}`}</span>
          {row.bestBpm === null ? null : <span>{`Best ${String(row.bestBpm)} bpm`}</span>}
        </span>
      </button>
    </li>
  );
}

/** A button that opens the file dialog for one file. */
function AddFile({ busy, kind, onFile }: { busy: boolean; kind: "plain" | "solid"; onFile: (file: File) => void }): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button kind={kind} large data-add-file="" aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : input.current?.click())}>
        Add a file
      </Button>
      {/* Not `accept`: a score under an odd name must still get its turn, and a wrong file is told what is wrong. */}
      <input
        ref={input}
        type="file"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          // Emptied, so that choosing the same file again is a change too.
          e.target.value = "";
          if (file !== undefined) onFile(file);
        }}
      />
    </>
  );
}

/**
 * What there is to play when nothing is open: the songs of the Library, the one
 * played last first, each opened with one press; progressions and exercises under
 * their own heading; and a file button for a new song. An empty Library says how
 * to fill it. A file chosen here is added and opened.
 */
export function Pick(): ReactNode {
  const { state, commands } = useLibrary();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = byPlayed(state.rows.filter((r) => r.kind !== "lens"));
  const songs = rows.filter((r) => r.kind === "song");
  const made = rows.filter((r) => r.kind !== "song");

  const open = (id: string): void => {
    setNote(null);
    void commands.openItem(id).then((r) => setNote(r.ok ? null : r.message));
  };
  const add = (file: File): void => {
    setNote(null);
    setBusy(true);
    void (async () => {
      const read = await commands.importFile(file);
      if (!read.ok) {
        commands.cancelImport();
        setNote(read.message);
        return;
      }
      const added = await commands.acceptImport();
      if (!added.ok || added.id === undefined) {
        commands.cancelImport();
        setNote(added.ok ? "That file could not be added." : added.message);
        return;
      }
      const opened = await commands.openItem(added.id);
      if (!opened.ok) setNote(opened.message);
    })().finally(() => setBusy(false));
  };

  if (state.status === "loading") return null;
  const empty = songs.length === 0 && made.length === 0;
  return (
    <div className="play-pick">
      {note === null ? null : (
        <p role="alert" className="play-idle-line">
          {note}
        </p>
      )}
      {empty ? (
        <div className="play-pick-empty">
          <p className="play-idle-line">{state.total === 0 ? "Your Library is empty." : "There are no songs in your Library yet."}</p>
          <p>Add a song to play: a Guitar Pro or MusicXML file, or a text file in alphaTex.</p>
          <p>
            <AddFile busy={busy} kind="solid" onFile={add} />
          </p>
        </div>
      ) : (
        <>
          {songs.length === 0 ? null : (
            <div>
              <Heading level={2} size={24}>
                Songs
              </Heading>
              <ul className="play-pick-list">
                {songs.map((r) => (
                  <Row key={r.id} row={r} open={open} />
                ))}
              </ul>
            </div>
          )}
          {made.length === 0 ? null : (
            <div>
              <Heading level={2} size={24}>
                Progressions and exercises
              </Heading>
              <ul className="play-pick-list">
                {made.map((r) => (
                  <Row key={r.id} row={r} open={open} />
                ))}
              </ul>
            </div>
          )}
          <p>
            <AddFile busy={busy} kind="plain" onFile={add} />
          </p>
        </>
      )}
      {busy ? <p className="play-pick-busy">Reading the file.</p> : null}
    </div>
  );
}
