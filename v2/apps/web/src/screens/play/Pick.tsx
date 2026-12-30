import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Go, Heading, TextLink } from "../../design";
import { dateWords } from "../../design/dates";
import { safeText } from "../../design/text";
import { Example } from "../../parts";
import { useLibrary, type LibraryRow } from "../../session";

/** Longest title or artist on a row, characters; a longer one wraps, it is cut only here. */
const TITLE_CHARS = 80;

/** The one played last first, then the newest added: the session lists them newest added first, and the sort keeps that order among days that are the same. */
function byPlayed(rows: readonly LibraryRow[]): LibraryRow[] {
  return [...rows].sort((a, b) => (b.lastPlayed ?? "").localeCompare(a.lastPlayed ?? ""));
}

function Row({ row, open }: { row: LibraryRow; open: (id: string) => void }): ReactNode {
  const facts = useId();
  const title = safeText(row.title, TITLE_CHARS);
  const artist = row.artist === null ? "" : safeText(row.artist, TITLE_CHARS);
  const played = dateWords(row.lastPlayed);
  return (
    <li>
      <button type="button" className="play-pick-open" data-control="link" aria-label={`Open ${title}${artist === "" ? "" : `, ${artist}`}`} aria-describedby={facts} onClick={() => open(row.id)}>
        <span className="play-pick-name">
          <bdi className="play-pick-title op-link-text">{title}</bdi>
          {artist === "" ? null : <bdi className="play-pick-artist">{artist}</bdi>}
        </span>
        <span className="play-pick-facts" id={facts}>
          <bdi>{safeText(row.source, 40)}</bdi>
          <span className={played === "" ? "play-pick-quiet" : undefined}>{played === "" ? "Not played yet" : `Played ${played}`}</span>
          {row.bestBpm === null ? null : <span>{`Played up to ${String(row.bestBpm)} bpm`}</span>}
        </span>
      </button>
    </li>
  );
}

/** A button that opens the file dialog for one file. */
function AddFile({ busy, onFile }: { busy: boolean; onFile: (file: File) => void }): ReactNode {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button large data-add-file="" aria-disabled={busy ? true : undefined} onClick={() => (busy ? undefined : input.current?.click())}>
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

/** A bar of tab, faded: what Play shows once a piece is open. Never real data. */
function TabExample(): ReactNode {
  const strings = [10, 24, 38, 52, 66, 80];
  const notes: readonly [number, number, string][] = [
    [30, 2, "7"],
    [56, 3, "9"],
    [82, 1, "10"],
    [108, 4, "7"],
    [134, 2, "10"],
    [160, 3, "9"],
    [186, 1, "7"],
  ];
  return (
    <Example of="a tab">
      <svg className="op-example-tab" viewBox="0 0 220 90" role="presentation" focusable="false">
        {strings.map((y) => (
          <line key={y} x1="0" x2="220" y1={y} y2={y} stroke="currentColor" strokeWidth="1" />
        ))}
        <line x1="1" x2="1" y1="10" y2="80" stroke="currentColor" strokeWidth="2" />
        <line x1="219" x2="219" y1="10" y2="80" stroke="currentColor" strokeWidth="2" />
        {notes.map(([x, string, fret]) => (
          <text key={x} x={x} y={(strings[string] ?? 0) + 5} textAnchor="middle" fontSize="14" fontWeight="800" fill="currentColor" stroke="var(--op-paper)" strokeWidth="5" paintOrder="stroke">
            {fret}
          </text>
        ))}
      </svg>
    </Example>
  );
}

/**
 * What there is to play when nothing is open: the songs of the Library, the one
 * played last first, each opened with one press; progressions and exercises under
 * their own heading; and a file button for a new song. An empty Library says how
 * to fill it. A file chosen here is added, and opened if the player is still here; one the Library
 * already has is opened and not added again.
 */
export function Pick(): ReactNode {
  const { state, commands } = useLibrary();
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Whether this list is still on the screen: it goes when a piece is opened or the screen is left. */
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  const rows = byPlayed(state.rows.filter((r) => r.kind !== "lens"));
  /** With only the demo piece to play there is nothing of the player's own: the empty page, which offers the demo. */
  const own = rows.filter((r) => r.demo !== true);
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
      // The Library has these very bytes: that song is opened, and no copy of it is added.
      const same = await commands.findSame(file);
      if (same !== null) {
        if (!here.current) return;
        const there = await commands.openItem(same.id);
        if (!there.ok) setNote(there.message);
        return;
      }
      const read = await commands.importFile(file);
      if (!read.ok) {
        // A replaced import is someone else's by now, and not this list's to cancel.
        if (read.reason !== "replaced") commands.cancelImport();
        setNote(read.message);
        return;
      }
      const added = await commands.acceptImport();
      if (!added.ok || added.id === undefined) {
        if (added.ok || added.reason !== "replaced") commands.cancelImport();
        setNote(added.ok ? "That file could not be added." : added.message);
        return;
      }
      // Added, with its note; a player who has moved on is not pulled back to it.
      if (!here.current) return;
      const opened = await commands.openItem(added.id);
      if (!opened.ok) setNote(opened.message);
    })().finally(() => setBusy(false));
  };

  if (state.status === "loading") return null;
  const empty = own.length === 0;
  const demo = state.demo;
  return (
    <div className="play-pick">
      {note === null ? null : (
        <p role="alert" className="play-idle-line">
          {note}
        </p>
      )}
      {empty ? (
        <div className="play-pick-empty">
          <div className="play-pick-empty-text">
            <p className="play-idle-line">A tab scrolls past while the neck shows where your fingers go.</p>
            <div className="play-pick-actions">
              <AddFile busy={busy} onFile={add} />
              {demo.here ? (
                <Go large onClick={() => open(demo.id)}>
                  Try the demo song
                </Go>
              ) : (
                <Button large onClick={() => void commands.bringBackDemo().then((r) => setNote(r.ok ? null : r.message))}>
                  Bring back the demo songs
                </Button>
              )}
            </div>
            <p>
              <TextLink href="#/library">All your songs</TextLink>
            </p>
          </div>
          <TabExample />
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
            <AddFile busy={busy} onFile={add} />
          </p>
        </>
      )}
      {busy ? <p className="play-pick-busy">Reading the file.</p> : null}
    </div>
  );
}
