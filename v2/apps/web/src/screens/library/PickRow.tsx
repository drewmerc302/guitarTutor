import { memo, useEffect, useRef, type ReactNode } from "react";
import { Check } from "../../design";
import { safeText } from "../../design/text";
import { TypeWord } from "./TypeWord";
import type { LibraryRow as Row } from "../../session";

const TITLE_CHARS = 120;

/**
 * A row in select mode (UX-13d): a checkbox labeled with the item's title, at its left, in place of the verb and More. A click anywhere
 * on the row chooses it (its label fills the row), and a shift-click chooses the range.
 */
export const PickRow = memo(function PickRow({ row, chosen, onPick }: { row: Row; chosen: boolean; onPick(id: string, range: boolean): void }): ReactNode {
  const title = safeText(row.title, TITLE_CHARS);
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
      if (e.target instanceof HTMLInputElement) latest.current(row.id, e.shiftKey);
      else if (e.shiftKey) {
        e.preventDefault();
        latest.current(row.id, true);
      }
    };
    el.addEventListener("click", click);
    return () => el.removeEventListener("click", click);
  }, [row.id]);
  return (
    <li ref={item} className="lib-row lib-pick-row" data-kind={row.kind} data-row-id={row.id} data-chosen={chosen ? "" : undefined}>
      <Check label={title} checked={chosen} note={<TypeWord row={row} />} onChange={() => undefined} />
    </li>
  );
});
