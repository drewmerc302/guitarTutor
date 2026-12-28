import { useId, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, TextField, Toggle } from "../../design";
import { safeText } from "../../design/text";
import { useCommands, usePlay, type Bookmark, type SongPlace } from "../../session";
import { usePopup } from "./BarField";

const NAME_CHARS = 60;

/** The name offered for a new bookmark: the part of the song its bar is in, else the bar. */
export const offeredName = (section: string | null | undefined, bar: number): string => safeText(section ?? "", NAME_CHARS).trim() || `Bar ${String(bar)}`;

/** A place in words: "Bar 55, Guitar 2". */
export const placeWords = (bar: number, track: string | undefined): string => `Bar ${String(bar)}${track === undefined ? "" : `, ${safeText(track, 60)}`}`;

/** One bookmark of the bar, to rename or remove. */
function Kept({ mark, track, onDone }: { mark: Bookmark; track: string | undefined; onDone: () => void }): ReactNode {
  const { play } = useCommands();
  const [name, setName] = useState(mark.name);
  const [wrong, setWrong] = useState<string>();
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const r = play.renameBookmark(mark.id, name);
    if (r.ok) onDone();
    else setWrong(r.message);
  };
  return (
    <form className="play-mark-form" noValidate aria-label={`Bookmark ${safeText(mark.name, NAME_CHARS)}`} onSubmit={submit}>
      <div className="play-mark-row">
        <TextField
          label="Name"
          autoComplete="off"
          maxLength={NAME_CHARS}
          value={name}
          error={wrong}
          onChange={(text) => {
            setName(text);
            setWrong(undefined);
          }}
        />
        <Button type="submit">Save</Button>
        <Button
          aria-label={`Remove ${safeText(mark.name, NAME_CHARS)}`}
          onClick={() => {
            play.removeBookmark(mark.id);
            onDone();
          }}
        >
          Remove
        </Button>
      </div>
      <p className="play-mark-place">{placeWords(mark.bar, track)}</p>
    </form>
  );
}

/**
 * The boxes of a bookmark for the place as it was when they came: a new one (its name, and the loop when one is set),
 * or, where the bar has some already, each of those to rename or remove and a way to add another. `onDone` is told once
 * something has been done.
 */
export function BookmarkBoxes({ onDone }: { onDone: () => void }): ReactNode {
  const bar = usePlay((s) => s.transport?.bar ?? 1);
  const loop = usePlay((s) => s.transport?.loop ?? null);
  const marks = usePlay((s) => s.bookmarks);
  const tracks = usePlay((s) => s.tracks);
  const sections = usePlay((s) => s.songMap?.inSection);
  const { play } = useCommands();
  const [at] = useState(() => ({ bar, loop: loop === null ? undefined : { from: loop.fromBar, to: loop.toBar } }));
  const [here] = useState(() => new Set((marks ?? []).filter((m) => m.bar === bar).map((m) => m.id)));
  const [adding, setAdding] = useState(false);
  const [withLoop, setWithLoop] = useState(true);
  const [typed, setTyped] = useState<string | null>(null);
  const [wrong, setWrong] = useState<string>();
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (adding) form.current?.querySelector("input")?.select();
  }, [adding]);
  const kept = (marks ?? []).filter((m) => here.has(m.id));
  const trackName = (id: string): string | undefined => tracks.find((t) => t.id === id)?.name;
  if (kept.length > 0 && !adding) {
    return (
      <div className="play-mark-boxes">
        {kept.map((m) => (
          <Kept key={m.id} mark={m} track={trackName(m.trackId)} onDone={onDone} />
        ))}
        <Button onClick={() => setAdding(true)}>Add another</Button>
      </div>
    );
  }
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
    <div className="play-mark-boxes">
      <form ref={form} className="play-mark-form" noValidate aria-label="New bookmark" onSubmit={submit}>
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
          <Button type="submit">Save</Button>
        </div>
        <p className="play-mark-place">{placeWords(place, tracks.find((t) => t.selected)?.name)}</p>
        {at.loop === undefined ? null : (
          <Toggle label={`With the loop, ${at.loop.from === at.loop.to ? `bar ${String(at.loop.from)}` : `bars ${String(at.loop.from)} to ${String(at.loop.to)}`}`} checked={withLoop} onChange={setWithLoop} />
        )}
      </form>
    </div>
  );
}

/**
 * The song's bookmarks by bar, and its sections, each a button that goes there: in More, where the song map does not show
 * them (`marks`: its flags are not there; `sections`: its names are not).
 */
export function BookmarkList({ marks: withMarks, sections: withSections, onGone }: { marks: boolean; sections: boolean; onGone: () => void }): ReactNode {
  const marks = usePlay((s) => s.bookmarks);
  const sections = usePlay((s) => s.songMap?.sections);
  const itemId = usePlay((s) => s.itemId);
  const { play } = useCommands();
  if (itemId === null) return null;
  const list = (label: string, places: readonly (SongPlace & { name: string })[]): ReactNode =>
    places.length === 0 ? null : (
      <ul className="play-mark-list" aria-label={label}>
        {places.map((m, i) => (
          <li key={i}>
            <Button
              onClick={() => {
                void play.openAt(itemId, m);
                onGone();
              }}
            >
              {`${safeText(m.name, NAME_CHARS)}, bar ${String(m.bar)}`}
            </Button>
          </li>
        ))}
      </ul>
    );
  return (
    <>
      {withMarks ? list("Bookmarks", [...(marks ?? [])].sort((a, b) => a.bar - b.bar)) : null}
      {withSections ? list("Sections", sections ?? []) : null}
    </>
  );
}

/** Bookmark in the row: a button that opens the boxes over it. `out`: the row has no room, and More has them. */
export function BookmarkField({ out }: { out: boolean }): ReactNode {
  const { open, setOpen, box, field, pop } = usePopup((shown) => shown.querySelector("input")?.select());
  const id = useId();
  useEffect(() => {
    if (out) setOpen(false);
  }, [out, setOpen]);
  return (
    <div ref={box} className="play-mark-field" data-out={out ? "" : undefined}>
      <Button ref={field} data-part="bookmark" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        Bookmark
      </Button>
      <div ref={pop} id={id} className="play-bar-pop play-mark-pop" role="group" aria-label="Bookmark this place" hidden={!open}>
        {open ? (
          <BookmarkBoxes
            onDone={() => {
              setOpen(false);
              field.current?.focus({ preventScroll: true });
            }}
          />
        ) : null}
      </div>
    </div>
  );
}
