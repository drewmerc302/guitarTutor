import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, Glyph } from "../../design";
import type { DeletedRow } from "../../session";
import { RowName } from "./RowWords";
import { TypeWord } from "./TypeWord";
import { rowLabels } from "./labels";

interface RecentlyDeletedProps {
  rows: readonly DeletedRow[];
  /** What the things on this page are called: "song", "item". */
  thing: "song" | "item";
  open: boolean;
  onOpen(open: boolean): void;
  onPutBack(id: string, name: string): void;
  /** Deletes all of them for good. */
  onForget(): void;
}

/** What was deleted from this page and can still be put back, at its foot: folded, each thing with the day it goes for good. */
export function RecentlyDeleted({ rows, thing, open, onOpen, onPutBack, onForget }: RecentlyDeletedProps): ReactNode {
  const [asking, setAsking] = useState(false);
  const labels = useMemo(() => rowLabels(rows.map((d) => d.row)), [rows]);
  const foot = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const ask = (next: boolean): void => {
    pressed.current = true;
    setAsking(next);
  };
  // The button that was pressed gives way to others: the focus goes to the first of them, never the one that deletes.
  useLayoutEffect(() => {
    if (pressed.current) foot.current?.querySelector("button")?.focus();
    pressed.current = false;
  }, [asking]);
  // The question is about the things that were there when it was asked.
  useEffect(() => setAsking(false), [rows.length, open]);
  if (rows.length === 0) return null;
  const all = rows.length === 1 ? `this ${thing}` : `all ${String(rows.length)} ${thing}s`;
  return (
    <section className="lib-gone" aria-label="Recently deleted">
      <button type="button" className="op-link lib-fold" data-control="link" data-gone-head="" aria-expanded={open} onClick={() => onOpen(!open)}>
        <span className="op-link-text">{`Recently deleted (${String(rows.length)})`}</span>
        <Glyph name="arrow-down" />
      </button>
      {open ? (
        <>
          <p className="lib-quiet">Everything you delete waits here for 30 days. After that it is gone for good.</p>
          <ul className="lib-gone-list" aria-label="Recently deleted">
            {rows.map(({ row, on, until }) => {
              const name = labels.get(row.id)?.name ?? "";
              return (
                <li key={row.id} data-gone={row.id}>
                  <RowName row={row} />
                  <TypeWord row={row} />
                  <span className="lib-when">
                    <span>{`Deleted ${on}`}</span>
                    <span>{`Kept until ${until}`}</span>
                  </span>
                  <Button aria-label={`Put back ${name}`} onClick={() => onPutBack(row.id, name)}>
                    Put back
                  </Button>
                </li>
              );
            })}
          </ul>
          {asking ? (
            <div ref={foot} className="lib-gone-ask" role="group" aria-label="Delete for good">
              <p>{`Delete ${all} for good? Nothing can bring ${rows.length === 1 ? "it" : "them"} back.`}</p>
              <Button onClick={() => ask(false)}>
                {rows.length === 1 ? "Keep it" : "Keep them"}
              </Button>
              <Button onClick={onForget}>Delete for good</Button>
            </div>
          ) : (
            <div ref={foot} className="lib-gone-ask">
              <Button onClick={() => ask(true)}>{`Delete ${all} for good`}</Button>
            </div>
          )}
        </>
      ) : null}
    </section>
  );
}
