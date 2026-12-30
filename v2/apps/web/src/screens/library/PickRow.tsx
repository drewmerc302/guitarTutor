import { memo, useEffect, useRef, type ReactNode } from "react";
import { Check } from "../../design";
import { RowFacts, RowName, RowWhen } from "./RowWords";
import { TypeWord } from "./TypeWord";
import type { LibraryRow as Row } from "../../session";

/**
 * A row in select mode (UX-13d): a checkbox at its left in place of the verb, no More, and everything else the row says, which is what
 * there is to choose by. A click anywhere on the row chooses it (its label fills the row), and a shift-click chooses the range.
 */
export const PickRow = memo(function PickRow({ row, id, versions = 1, lists, name, chosen, onPick }: { row: Row; /** What the choice goes by: the song. */ id: string; /** How many versions of the song there are, all of them chosen with it. */ versions?: number; lists?: string; /** What the box is called when it is read out. */ name: string; chosen: boolean; onPick(id: string, range: boolean): void }): ReactNode {
  const item = useRef<HTMLLIElement>(null);
  const latest = useRef(onPick);
  useEffect(() => {
    latest.current = onPick;
  });
  // One listener for the whole row, so that the box, its face and the room round it all do the same: a click on the face of
  // a box with the shift key down does not reach the box in Chrome, and the range is wanted all the same.
  useEffect(() => {
    const el = item.current;
    if (el === null) return undefined;
    const click = (e: MouseEvent): void => {
      if (e.target instanceof HTMLInputElement) latest.current(id, e.shiftKey);
      else if (e.shiftKey) {
        e.preventDefault();
        latest.current(id, true);
      }
    };
    el.addEventListener("click", click);
    return () => el.removeEventListener("click", click);
  }, [id]);
  return (
    <li ref={item} className="lib-row lib-pick-row" data-kind={row.kind} data-row-id={row.id} data-chosen={chosen ? "" : undefined}>
      <Check
        aria-label={name}
        label={
          <>
            <RowName row={row} />
            <RowFacts row={row} song={name} lists={lists} first={versions > 1 ? <span className="lib-quiet">{`${String(versions)} versions`}</span> : undefined} />
          </>
        }
        checked={chosen}
        note={
          <>
            <TypeWord row={row} />
            <RowWhen row={row} />
          </>
        }
        onChange={() => undefined}
      />
    </li>
  );
});
