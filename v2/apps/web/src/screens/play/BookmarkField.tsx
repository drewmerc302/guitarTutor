import { useId, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Glyph, inertWhen, TextField, Toggle } from "../../design";
import { safeText } from "../../design/text";
import { loopBarsWords } from "../../parts/ribbonLayout";
import { useCommands, usePlay, type Bookmark } from "../../session";
import { usePopup } from "../../parts";

const NAME_CHARS = 60;

/** The name offered for a new bookmark: the part of the song its bar is in, else the bar. */
export const offeredName = (section: string | null | undefined, bar: number): string => safeText(section ?? "", NAME_CHARS).trim() || `Bar ${String(bar)}`;

/** One bookmark: a press on its name goes there; beside it, to move it here, to rename it or to remove it. `at`: the bar it would move to. */
function Kept({ mark, at, onGone }: { mark: Bookmark; at: number; onGone: () => void }): ReactNode {
  const { play } = useCommands();
  /** The name being typed; `null` while it is not being renamed. */
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string>();
  const [moved, setMoved] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const renaming = typed !== null;
  const was = useRef(false);
  useEffect(() => {
    if (renaming) row.current?.querySelector("input")?.select();
    else if (was.current) row.current?.querySelector<HTMLElement>("[data-part=rename]")?.focus({ preventScroll: true });
    was.current = renaming;
  }, [renaming]);
  const name = safeText(mark.name, NAME_CHARS);
  if (typed !== null) {
    const submit = (e: FormEvent): void => {
      e.preventDefault();
      const r = play.renameBookmark(mark.id, typed);
      if (r.ok) setTyped(null);
      else setWrong(r.message);
    };
    return (
      <li ref={row}>
        <form className="play-mark-row" noValidate aria-label={`Rename ${name}`} onSubmit={submit}>
          <TextField
            label="Name"
            autoComplete="off"
            maxLength={NAME_CHARS}
            value={typed}
            error={wrong}
            onChange={(text) => {
              setTyped(text);
              setWrong(undefined);
            }}
          />
          <Button type="submit">Save</Button>
          <Button onClick={() => setTyped(null)}>Cancel</Button>
        </form>
      </li>
    );
  }
  return (
    <li ref={row} className="play-mark-kept" data-moved={moved ? "" : undefined}>
      <button
        type="button"
        className="play-mark-go"
        aria-label={`Go to ${name}, bar ${String(mark.bar)}`}
        onClick={() => {
          play.goToBookmark(mark.id);
          onGone();
        }}
      >
        <span className="play-mark-name">{name}</span> <span className="play-mark-bar">{`bar ${String(mark.bar)}`}</span>
      </button>
      <Button aria-label={`Move ${name} to bar ${String(at)}`} {...inertWhen(mark.bar === at, () => {
          setMoved(true);
          play.moveBookmark(mark.id, at);
        })}>
        {`Move to bar ${String(at)}`}
      </Button>
      <Button data-part="rename" aria-label={`Rename ${name}`} onClick={() => setTyped(mark.name)}>
        Rename
      </Button>
      <Button aria-label={`Remove ${name}`} onClick={() => play.removeBookmark(mark.id)}>
        Remove
      </Button>
    </li>
  );
}

/**
 * The bookmarks of the song: a new one for the place as it was when this came (its name, and the loop when one is set), and under it those
 * there are, by bar. `onDone` is told once one was added or gone to.
 */
export function BookmarkPanel({ onDone }: { onDone: () => void }): ReactNode {
  const bar = usePlay((s) => s.transport?.bar ?? 1);
  const loop = usePlay((s) => s.transport?.loop ?? null);
  const marks = usePlay((s) => s.bookmarks);
  const sections = usePlay((s) => s.songMap?.inSection);
  const { play } = useCommands();
  // While the piece plays the bar goes on: what the buttons say must not.
  const [at] = useState(() => ({ bar, loop: loop === null ? undefined : { from: loop.fromBar, to: loop.toBar } }));
  const [withLoop, setWithLoop] = useState(true);
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string>();
  const list = useRef<HTMLDivElement>(null);
  const count = marks?.length ?? 0;
  // One that was moved among the others, or removed, takes the focus with it: it goes to the one that moved, else to the first.
  useEffect(() => {
    const box = list.current;
    if (box === null || document.activeElement !== document.body) return;
    const to = box.querySelector<HTMLElement>("[data-moved] .play-mark-go") ?? box.querySelector<HTMLElement>(".play-mark-go") ?? box.querySelector("input");
    to?.focus({ preventScroll: true });
  }, [marks]);
  const looped = withLoop ? at.loop : undefined;
  const place = looped?.from ?? at.bar;
  const name = typed ?? offeredName(sections?.[place - 1], place);
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const r = play.addBookmark(name, { bar: place, ...(looped === undefined ? {} : { loop: looped }) });
    if (r.ok) onDone();
    else setWrong(r.message);
  };
  return (
    <div ref={list} className="play-mark-boxes">
      <form className="play-mark-form" noValidate aria-label="New bookmark" onSubmit={submit}>
        <div className="play-mark-row">
          <TextField
            label="Name"
            autoComplete="off"
            maxLength={NAME_CHARS}
            value={name}
            error={wrong}
            onChange={(text) => {
              setTyped(text);
              setWrong(undefined);
            }}
          />
          <Button type="submit">{`Bookmark bar ${String(place)}`}</Button>
        </div>
        {at.loop === undefined ? null : (
          <Toggle label={`With the loop, ${loopBarsWords(at.loop.from, at.loop.to)}`} checked={withLoop} onChange={setWithLoop} />
        )}
      </form>
      {marks === null || count === 0 ? null : (
        <ul className="play-mark-all" aria-label="Bookmarks">
          {[...marks]
            .sort((a, b) => a.bar - b.bar)
            .map((m) => (
              <Kept key={m.id} mark={m} at={at.bar} onGone={onDone} />
            ))}
        </ul>
      )}
    </div>
  );
}

/** The song's sections, each a button that goes there: in More, where the song map does not show their names. */
export function SectionList({ onGone }: { onGone: () => void }): ReactNode {
  const sections = usePlay((s) => s.songMap?.sections) ?? [];
  const itemId = usePlay((s) => s.itemId);
  const { play } = useCommands();
  if (itemId === null || sections.length === 0) return null;
  return (
    <ul className="play-mark-list" aria-label="Sections">
      {sections.map((s) => (
        <li key={s.bar}>
          <Button
            onClick={() => {
              void play.openAt(itemId, { bar: s.bar });
              onGone();
            }}
          >
            {`${safeText(s.name, NAME_CHARS)}, bar ${String(s.bar)}`}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * Bookmarks, beside the bar number: a button that opens the song's bookmarks under it. It says how many there are. `short`: a flag and the
 * number, where the row is one line. Nothing for a piece that keeps none.
 */
export function BookmarksButton({ short }: { short: boolean }): ReactNode {
  const count = usePlay((s) => s.bookmarks?.length ?? null);
  // With some, the first of them is what is wanted most; without, the name of the new one.
  const { open, setOpen, box, field, pop, close } = usePopup((shown) => {
    const first = shown.querySelector<HTMLElement>(".play-mark-go");
    if (first === null) shown.querySelector("input")?.select();
    else first.focus({ preventScroll: true });
  });
  const id = useId();
  if (count === null) return null;
  return (
    <div ref={box} className="play-mark-field">
      <Button ref={field} data-part="bookmark" aria-label={count === 0 ? "Bookmarks" : `Bookmarks, ${String(count)}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <Glyph name="bookmark" />
        {short ? null : <span>Bookmarks</span>}
        {count === 0 ? null : <span className="play-mark-count">{count}</span>}
      </Button>
      <div ref={pop} id={id} className="play-bar-pop play-mark-pop" role="group" aria-label="Bookmarks of this song" hidden={!open}>
        {open ? <BookmarkPanel onDone={close} /> : null}
      </div>
    </div>
  );
}
