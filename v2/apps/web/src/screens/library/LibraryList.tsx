import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PickRow } from "./PickRow";
import { chosenIn, deleteWords, NONE as NO_SELECTION, rangeTo, selectAll, selectedWords, toggle, type Selection } from "./select";
import { Button, Check, Choice, LinkButton, SearchField, Select, Tabs, TextLink } from "../../design";
import { safeText } from "../../design/text";
import { Example } from "../../parts";
import { useCommands, useLibrary, type ItemKind, type LibraryRow as LibraryItem, type Shelf, type SongSort } from "../../session";
import { ChooseFiles, ChooseFolder } from "./ChooseFiles";
import { LibraryRow, type RowActions } from "./LibraryRow";
import { RecentlyDeleted } from "./RecentlyDeleted";
import { pick, useFocusSoon } from "./focus";
import { rowLabels } from "./labels";
import { SONG_KINDS, fileType, songKind, typesIn, type SongKind } from "./itemType";

type KindTab = "all" | ItemKind;

/** What is saved while practicing, by kind; songs are a page of their own. */
const KINDS: readonly { id: KindTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "progression", label: "Progressions" },
  { id: "exercise", label: "Exercises" },
  { id: "lens", label: "Saved views" },
];

/** The first of the kinds and of the files, which shows every song. */
const ALL = "all";

/** The orders, and what each says of the way around it is: as it comes, and turned. */
const SORTS: Readonly<Record<SongSort, { label: string; turned?: string; ways: readonly [string, string] }>> = {
  added: { label: "Newest", turned: "Oldest", ways: ["newest first", "oldest first"] },
  played: { label: "Last played", ways: ["latest first", "longest ago first"] },
  title: { label: "Title", ways: ["A to Z", "Z to A"] },
  artist: { label: "Artist", ways: ["A to Z", "Z to A"] },
};
const ORDER: readonly SongSort[] = ["added", "played", "title", "artist"];

/** What the songs can be narrowed to besides their type. */
type Only = "unplayed" | "marked";
const ONLY: Readonly<Record<Only, { label: string; none: string; has(row: LibraryItem): boolean }>> = {
  unplayed: { label: "Not played yet", none: "You have played every song here.", has: (r) => r.lastPlayed === null },
  marked: { label: "With bookmarks", none: "No bookmarks here yet. Press Bookmark while a song plays.", has: (r) => (r.bookmarks?.length ?? 0) > 0 },
};

/** What an empty kind says, and where to go from there. */
const NONE: Record<ItemKind, { line: string; go?: { label: string; screen: "practice" } }> = {
  song: { line: "No songs yet." },
  progression: { line: "No progressions yet." },
  exercise: { line: "No exercises yet. Press Save beside the title of a practice page.", go: { label: "Go to Practice", screen: "practice" } },
  lens: { line: "No saved views yet. An interval you save in Practice appears here.", go: { label: "Go to Practice", screen: "practice" } },
};

/** A faded list of three rows, for the page with no songs: what it looks like once it holds something. */
function ListExample(): ReactNode {
  const rows: readonly [string, string, string][] = [
    ["Song title", "Animated tab, Guitar Pro", "Played 2026-12-20, stopped at bar 9"],
    ["Another song", "Animated tab, PDF", "Played 2026-12-18"],
    ["A song with words", "Chord sheet, PDF", "Not played yet"],
  ];
  return (
    <Example of="your songs">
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

/** What an item is, in the word its row has for it. */
const kindWords = (row: LibraryItem): string => (row.kind === "song" ? SONG_KINDS[songKind(row)].one : row.source);

/** How long the typing has to pause before the number of matches is said, ms. */
const PAUSE_MS = 600;

const resultsWords = (n: number): string => (n === 0 ? "No results" : `${String(n)} result${n === 1 ? "" : "s"}`);

export interface LibraryListProps {
  /** Which page this is. */
  shelf: Shelf;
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
 * drop zone and its button. A delete is made at once: the last one has an Undo over the
 * list, and everything deleted waits at the foot of the page for 30 days.
 */
export function LibraryList({ shelf, onFiles, onFolder, onShown, say }: LibraryListProps): ReactNode {
  const { state, commands } = useLibrary();
  const { shell, play } = useCommands();
  const box = useRef<HTMLDivElement>(null);
  const focusSoon = useFocusSoon(box);

  const onShelf = (r: { kind: ItemKind }): boolean => (r.kind === "song") === (shelf === "songs");
  // The songs by what opening one shows, and among those by the file they came from: offered once there are two, and a type that is gone shows them all again.
  const [songs, setSongs] = useState<SongKind | typeof ALL>(ALL);
  const [wanted, setWanted] = useState(ALL);
  const { all: every } = state.shelves.songs;
  const counts = useMemo(() => ({ tab: every.filter((r) => songKind(r) === "tab").length, sheet: every.filter((r) => songKind(r) === "sheet").length }), [every]);
  const types = useMemo(() => (shelf === "songs" ? typesIn(every.filter((r) => songs === ALL || songKind(r) === songs)) : []), [every, shelf, songs]);
  const type = types.length > 1 && types.some((t) => t.type === wanted) ? wanted : ALL;
  const [only, setOnly] = useState<Only | typeof ALL>(ALL);
  const typed = (r: LibraryItem): boolean => (songs === ALL || songKind(r) === songs) && (type === ALL || (r.demo !== true && fileType(r) === type));
  const rows = useMemo(() => state.rows.filter((r) => onShelf(r) && (shelf === "saved" || (typed(r) && (only === ALL || ONLY[only].has(r))))), [state.rows, shelf, songs, type, only]);
  const narrowed = useMemo(() => (["unplayed", "marked"] as const).map((o) => ({ value: o, label: `${ONLY[o].label} (${String(every.filter((r) => typed(r) && ONLY[o].has(r)).length)})` })), [every, songs, type]);
  const removed = state.removed !== null && onShelf(state.removed) ? state.removed : null;
  const deleted = useMemo(() => state.deleted.filter((d) => onShelf(d.row)), [state.deleted, shelf]);
  const [goneOpen, setGoneOpen] = useState(false);
  const closest = state.closest[shelf];
  // What the search finds here and the filters keep out.
  const outside = state.search.trim() === "" ? 0 : Math.max(0, state.matches[shelf].count - rows.length);
  const filters = shelf === "songs" ? [songs === ALL ? "" : SONG_KINDS[songs].many, type === ALL ? "" : type, only === ALL ? "" : ONLY[only].label] : [KINDS.find((k) => k.id === state.kind)?.label ?? ""];
  const within = filters.filter((f) => f !== "").join(", ");
  const showAll = (): void => {
    setSongs(ALL);
    setWanted(ALL);
    setOnly(ALL);
    commands.setKind(null);
  };
  // The kind and the search are for the page they were made on.
  useEffect(
    () => () => {
      commands.setKind(null);
      commands.setSearch("");
    },
    [commands],
  );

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
  const hidden = sel.ids.size - count;
  useEffect(() => {
    if (selecting) say(selectedWords(count, hidden));
  }, [selecting, count, hidden, say]);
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
  const shown = useRef("");
  useEffect(() => {
    shown.current = `${resultsWords(rows.length)}${outside === 0 ? "" : `, ${String(outside)} more outside ${within}`}`;
  });

  // How many items match, once the search or the kind has changed and stayed so for a moment.
  const key = `${state.kind ?? "all"}|${songs}|${type}|${only}|${state.search}`;
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const before = lastKey.current;
    lastKey.current = key;
    if (before === null || before === key) return undefined;
    const timer = setTimeout(() => say(shown.current), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [key, say]);

  const actions = useMemo<RowActions>(
    () => ({
      open: (id) => void commands.openItem(id),
      openAt: (id, mark) => void play.openAt(id, mark),
      rename: (id, title, artist) => commands.renameItem(id, title, artist),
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

  /** `next` is the deleted thing beside it, where the focus goes when it is put back from among them. */
  const restore = (id: string, name: string, next?: string): void => {
    void commands.restoreItem(id).then((r) => {
      if (!r.ok) return say(r.message);
      say(`Put back \u201c${name}\u201d.`);
      focusSoon((root) => (next === undefined ? null : pick(root, `[data-gone="${CSS.escape(next)}"] button`)) ?? pick(root, `[data-row-id="${CSS.escape(id)}"] [data-row-verb]`) ?? pick(root, "input[type=search]") ?? pick(root, "[data-add-file]"));
    });
  };

  const undoName = removed === null ? "" : safeText(removed.title, 60);
  const undo =
    removed === null ? null : (
      <div className="lib-removed" data-undo={removed.id}>
        <span className="lib-removed-name">
          Deleted <bdi>{undoName}</bdi>
        </span>
        <Button aria-label={`Undo deleting ${undoName}`} onClick={() => restore(removed.id, undoName)}>
          Undo
        </Button>
        <LinkButton
          onClick={() => {
            setGoneOpen(true);
            focusSoon((root) => pick(root, "[data-gone-head][aria-expanded=true]"));
          }}
        >
          Recently deleted
        </LinkButton>
      </div>
    );
  const thing = shelf === "songs" ? "song" : "item";
  const gone = selecting ? null : (
    <RecentlyDeleted
      rows={deleted}
      thing={thing}
      open={goneOpen}
      onOpen={setGoneOpen}
      onPutBack={(id, name) => {
        const at = deleted.findIndex((d) => d.row.id === id);
        const next = deleted[at + 1] ?? deleted[at - 1];
        restore(id, name, next?.row.id);
      }}
      onForget={() => {
        const n = deleted.length;
        void commands.forgetDeleted(deleted.map((d) => d.row.id)).then(() => {
          say(`Deleted ${String(n)} ${thing}${n === 1 ? "" : "s"} for good.`);
          focusSoon((root) => pick(root, "input[type=search]") ?? pick(root, "[data-add-file]"));
        });
      }}
    />
  );

  const total = state.shelves[shelf].count;
  const search = safeText(state.search, 40);
  /** Shows what the filters keep out, and goes to the first of what was found. */
  const showOutside = (
    <Button
      onClick={() => {
        showAll();
        focusSoon((root) => pick(root, ".lib-list [data-row-verb]"));
      }}
    >
      {outside === 1 ? "Show it" : "Show them"}
    </Button>
  );
  const others = `${String(outside)} other ${thing}${outside === 1 ? "" : "s"}`;
  let body: ReactNode;
  if (state.status === "loading") body = <p className="lib-quiet">Reading the library.</p>;
  else if (total === 0 && shelf === "saved") {
    body = (
      <>
        {undo}
        <div className="lib-empty">
          <div className="lib-empty-text">
            <p className="lib-line">Nothing saved yet.</p>
            <p className="lib-quiet">Press Save beside the title of a practice page, and it waits here with its tempo and tuning.</p>
          </div>
          <ViewExample />
        </div>
      </>
    );
  } else if (total === 0) {
    body = (
      <>
        {undo}
        <div className="lib-empty">
          <div className="lib-empty-text">
            <p className="lib-line">No songs yet.</p>
            <p className="lib-quiet">Drop a Guitar Pro, MusicXML, alphaTex or PDF file here, or choose one.</p>
            <div className="lib-empty-actions">
              <ChooseFiles label="Add a file" large onFiles={onFiles} />
              <ChooseFolder onFiles={onFolder} />
              <Button large onClick={() => void commands.bringBackDemo().then((r) => say(r.ok ? "The demo songs are back." : r.message))}>
                Bring back the demo songs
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
      const items = (
        <ul className="lib-list" aria-label={shelf === "songs" ? "Your songs" : "Saved practice"}>
          {rows.map((row) =>
            selecting ? (
              <PickRow key={row.id} row={row} name={labels.get(row.id)?.open ?? row.title} chosen={sel.ids.has(row.id)} onPick={pickRow} />
            ) : (
              <LibraryRow key={row.id} row={row} label={labels.get(row.id) ?? { name: row.title, open: row.title }} actions={actions} />
            ),
          )}
        </ul>
      );
      list = (
        <>
          {search !== "" && state.matches[shelf].near ? <p className="lib-near">{`Nothing matches \u201c${search}\u201d to the letter. This is close:`}</p> : null}
          {items}
          {outside === 0 || selecting ? null : (
            <div className="lib-none">
              <p>{`${others} outside ${within} match${outside === 1 ? "es" : ""} too.`}</p>
              {showOutside}
            </div>
          )}
        </>
      );
    } else if (outside > 0) {
      list = (
        <div className="lib-none">
          <p className="lib-line">{`Nothing in ${within} matches \u201c${search}\u201d.`}</p>
          <p>{`${others} ${outside === 1 ? "does" : "do"}.`}</p>
          {showOutside}
        </div>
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
          {closest.length === 0 ? null : (
            <div className="lib-closest">
              <p className="lib-fact-label">Closest names</p>
              <ul>
                {closest.map((c) => (
                  <li key={c.id}>
                    <LinkButton
                      aria-label={[c.title, c.artist ?? "", kindWords(c)].filter((w) => w !== "").map((w) => safeText(w, 60)).join(", ")}
                      onClick={() => {
                        showAll();
                        commands.setSearch(c.title);
                        // The name goes with the message: the focus is on the first thing it found.
                        focusSoon((root) => pick(root, ".lib-list [data-row-verb]"));
                      }}
                    >
                      {safeText(c.title, 60)}
                    </LinkButton>
                    <span className="lib-quiet">
                      {(c.artist ?? "") === "" ? null : (
                        <>
                          <bdi>{safeText(c.artist ?? "", 60)}</bdi>
                          {", "}
                        </>
                      )}
                      {kindWords(c)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    } else if (shelf === "songs" && only !== ALL && every.some(typed)) {
      list = (
        <div className="lib-none">
          <p className="lib-line">{ONLY[only].none}</p>
          <Button onClick={() => setOnly(ALL)}>Show every song</Button>
        </div>
      );
    } else if (shelf === "songs" && songs !== ALL) {
      list = (
        <div className="lib-none">
          <p className="lib-line">{SONG_KINDS[songs].none}</p>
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
    if (selecting) {
      const all = count > 0 && count === shownIds.length;
      list = (
        <div className="lib-picking">
          {/* It stays at the top of the window while the rows go by under it. */}
          <div className="lib-pick-head">
            <Check data-select-all="" label={`Select all ${String(shownIds.length)}`} checked={all} mixed={count > 0 && !all} onChange={() => setSel(all ? NO_SELECTION : selectAll(shownIds))} />
            <span className="lib-count">{selectedWords(count, hidden)}</span>
            {count > 0 ? <Button onClick={deleteChosen}>{deleteWords(count, shelf === "songs" ? "song" : "item")}</Button> : null}
            <Button onClick={leave}>Done</Button>
          </div>
          {list}
        </div>
      );
    }
    const sort = SORTS[state.sort];
    body = (
      <>
        <div className="lib-bar">
          <SearchField label="Search" value={state.search} maxLength={80} autoComplete="off" spellCheck={false} onChange={commands.setSearch} />
          {selecting ? null : (
            <div className="lib-buttons">
              {shelf === "saved" ? null : (
                <>
                  <ChooseFiles label="Add a file" onFiles={onFiles} />
                  <ChooseFolder onFiles={onFolder} />
                </>
              )}
              <Button
                data-select=""
                onClick={() => {
                  setSelecting(true);
                  focusSoon((root) => pick(root, "[data-select-all]"));
                }}
              >
                Select
              </Button>
              {shelf === "songs" ? null : (
                <TextLink href="#/practice/progressions/own">Build a progression</TextLink>
              )}
            </div>
          )}
        </div>
        {shelf === "songs" ? (
          <>
            {selecting ? null : (
              <p className="lib-strip">
                <strong>Drop a Guitar Pro or PDF file here</strong> <span>or anywhere on this page</span>
              </p>
            )}
            <div className="lib-view">
              <Choice<SongKind | typeof ALL>
                legend="Show"
                options={[{ value: ALL, label: `All ${String(total)}` }, ...(["tab", "sheet"] as const).map((k) => ({ value: k, label: `${SONG_KINDS[k].many} ${String(counts[k])}` }))]}
                value={songs}
                onChange={setSongs}
              />
              {types.length > 1 ? (
                <Select<string> label="File" list options={[{ value: ALL, label: "Any file" }, ...types.map((t) => ({ value: t.type, label: `${t.type} (${String(t.count)})` }))]} value={type} onChange={setWanted} />
              ) : null}
              <Select<Only | typeof ALL> label="Only" list options={[{ value: ALL, label: "Every song" }, ...narrowed]} value={only} onChange={setOnly} />
              <Choice
                legend="Sort by"
                options={ORDER.map((o) => ({ value: o, label: (o === state.sort && state.turned ? SORTS[o].turned : undefined) ?? SORTS[o].label }))}
                value={state.sort}
                onChange={(o) => commands.setSort(o)}
                again={{ turned: state.turned, says: sort.ways[state.turned ? 1 : 0], onAgain: () => commands.setSort(state.sort, !state.turned) }}
              />
            </div>
            {undo}
            {list}
          </>
        ) : (
          <Tabs label="Show" tabs={KINDS} value={state.kind ?? "all"} onChange={(id) => commands.setKind(id === "all" ? null : id)}>
            {undo}
            {list}
          </Tabs>
        )}
      </>
    );
  }

  return (
    <div ref={box} className="lib-contents">
      {state.status === "ready" && total === 0 && shelf === "saved" ? (
        <div className="lib-bar lib-bar-end">
          <TextLink href="#/practice/progressions/own">Build a progression</TextLink>
        </div>
      ) : null}
      {body}
      {state.status === "ready" ? gone : null}
    </div>
  );
}
