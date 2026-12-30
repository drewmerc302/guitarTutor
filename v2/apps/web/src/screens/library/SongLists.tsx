import type { KeyboardEvent, ReactNode } from "react";
import { Button, Check, Choice } from "../../design";
import { safeText } from "../../design/text";
import { NameForm, NamePopup, usePopup } from "../../parts";
import { LIST_NAME_CHARS, songKey, useLibrary, type LibraryRow, type SongList } from "../../session";

/** What stands for no list: every song. Lists have ids, which are never empty. */
const EVERY = "";

/** A list's name, safe to show. */
export const nameOf = (list: SongList): string => safeText(list.name, LIST_NAME_CHARS);

/** The names of the lists a song is in, but for the one that is shown. */
export const listsOf = (row: LibraryRow, lists: readonly SongList[], shown: string | null): string =>
  lists
    .filter((l) => l.id !== shown && l.songs.has(songKey(row)))
    .map(nameOf)
    .join(", ");

/** The player's lists in a row over the songs: a press shows one of them. The one that is shown can be renamed and deleted. */
export function SongLists({ total, fixed, say }: { /** How many songs there are. */ total: number; /** Only to choose from: nothing about the lists can be changed now. */ fixed: boolean; say(text: string): void }): ReactNode {
  const { state, commands } = useLibrary();
  const shown = state.lists.find((l) => l.id === state.list);
  const name = shown === undefined ? "" : nameOf(shown);
  return (
    <div className="lib-lists">
      <Choice<string>
        legend="Your lists"
        all
        chips
        options={[{ value: EVERY, label: `Every song ${String(total)}` }, ...state.lists.map((l) => ({ value: l.id, label: `${nameOf(l)} ${String(l.songs.size)}` }))]}
        value={state.list ?? EVERY}
        onChange={(id) => commands.showList(id === EVERY ? null : id)}
      />
      {fixed ? null : (
        <div className="lib-buttons">
          <NamePopup
            label="New list"
            offered=""
            maxLength={LIST_NAME_CHARS}
            onSave={(typed) => {
              const r = commands.addList(typed);
              if (!r.ok) return r.message;
              commands.showList(r.id ?? null);
              say(`Made the list ${safeText(typed, LIST_NAME_CHARS)}.`);
              return null;
            }}
          />
          {shown === undefined ? null : (
            <>
              <NamePopup
                key={shown.id}
                label="Rename list"
                name={`Rename the list ${name}`}
                offered={name}
                maxLength={LIST_NAME_CHARS}
                onSave={(typed) => {
                  const r = commands.renameList(shown.id, typed);
                  return r.ok ? null : r.message;
                }}
              />
              <Button aria-label={`Delete the list ${name}`} onClick={() => commands.deleteList(shown.id)}>
                Delete list
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** The lists among the actions of a song: a box for each, and a new one with the song in it. */
export function RowLists({ row, name, onKeyDown }: { row: LibraryRow; name: string; onKeyDown(e: KeyboardEvent): void }): ReactNode {
  const { state, commands } = useLibrary();
  return (
    <div className="lib-row-lists" role="group" aria-label={`Lists with ${name}`}>
      <span className="lib-fact-label">In your lists</span>
      {state.lists.map((l) => (
        <Check key={l.id} label={<bdi>{nameOf(l)}</bdi>} checked={l.songs.has(songKey(row))} onKeyDown={onKeyDown} onChange={(into) => commands.putInList(l.id, [row.id], into)} />
      ))}
      <NamePopup
        label="New list"
        name={`New list with ${name}`}
        offered=""
        maxLength={LIST_NAME_CHARS}
        onSave={(typed) => {
          const r = commands.addList(typed, [row.id]);
          return r.ok ? null : r.message;
        }}
      />
    </div>
  );
}

/** The button that puts the songs that are chosen into a list: under it the lists, and the name for a new one. */
export function AddToList({ ids, onDone }: { ids: readonly string[]; onDone(): void }): ReactNode {
  const { state, commands } = useLibrary();
  const { open, setOpen, box, field, pop } = usePopup((shown) => shown.querySelector<HTMLElement>("button, input")?.focus());
  // The songs of the list that is shown are in it.
  const others = state.lists.filter((l) => l.id !== state.list);
  return (
    <div ref={box} className="op-pop">
      <Button ref={field} aria-expanded={open} onClick={() => setOpen(!open)}>
        Add to a list
      </Button>
      {open ? (
        <div ref={pop} className="op-pop-panel lib-add-to">
          {others.length === 0 ? null : (
            <ul aria-label="Your lists">
              {others.map((l) => (
                <li key={l.id}>
                  <Button
                    onClick={() => {
                      if (commands.putInList(l.id, ids, true, true).ok) onDone();
                    }}
                  >
                    <bdi>{nameOf(l)}</bdi>
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <NameForm
            title="New list with these songs"
            label="Or a new list"
            offered=""
            maxLength={LIST_NAME_CHARS}
            onSave={(typed) => {
              const r = commands.addList(typed, ids, true);
              if (!r.ok) return r.message;
              onDone();
              return null;
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
