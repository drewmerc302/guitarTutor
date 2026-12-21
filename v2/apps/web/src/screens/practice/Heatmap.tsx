import type { HeatmapCell, IsoDate } from "@gt/contracts";
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { dayWords, heatmapWeeks, monthWords } from "./words";

export interface HeatmapProps {
  /** Every day of the span, oldest first, the last one today. */
  cells: readonly HeatmapCell[];
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

/** What the arrow keys do: weeks across, days down. */
const STEPS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const NOWHERE = [0, 0] as const;

/**
 * Sixteen weeks of practice, a column to a week and a row to a weekday. How
 * much was done is the height of the ink in the square, so it reads in black
 * and white; each day is a button named in words, and the one picked, by arrow
 * key or by pointer, is read out under the grid.
 */
export function Heatmap({ cells }: HeatmapProps): ReactNode {
  const weeks = useMemo(() => heatmapWeeks(cells), [cells]);
  const today = cells[cells.length - 1];
  const table = useRef<HTMLTableElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** The one day that the Tab key arrives on, and the day the readout is about. */
  const [stop, setStop] = useState<IsoDate | null>(null);
  const [hover, setHover] = useState<IsoDate | null>(null);
  const resting = stop ?? today?.date;
  const shown = hover ?? resting;
  const readout = cells.find((c) => c.date === shown);

  // On a narrow screen the newest weeks, on the right, are the ones to see.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el !== null) el.scrollLeft = el.scrollWidth;
  }, []);

  const move = (e: KeyboardEvent<HTMLButtonElement>): void => {
    const [dWeek, dDay] = STEPS[e.key] ?? NOWHERE;
    if (dWeek === 0 && dDay === 0) return;
    const at = e.currentTarget.dataset.date;
    const week = weeks.findIndex((w) => w.some((c) => c?.date === at));
    const day = weeks[week]?.findIndex((c) => c?.date === at) ?? -1;
    const to = weeks[week + dWeek]?.[day + dDay];
    if (to === undefined || to === null) return;
    e.preventDefault();
    table.current?.querySelector<HTMLElement>(`[data-date="${to.date}"]`)?.focus();
  };

  return (
    <div className="practice-heat" data-part="heatmap">
      <div ref={scroller} className="practice-heat-scroll">
        <table ref={table} className="practice-heat-table">
          <caption className="op-hidden">Practice in the last 16 weeks, a button for each day</caption>
          <thead aria-hidden="true">
            <tr>
              <th />
              {weeks.map((week, w) => {
                const first = week.find((c) => c !== null)?.date;
                const before = weeks[w - 1]?.find((c) => c !== null)?.date;
                const month = first === undefined ? "" : monthWords(first);
                return <th key={w}>{before === undefined || monthWords(before) !== month ? month : ""}</th>;
              })}
            </tr>
          </thead>
          <tbody>
            {WEEKDAYS.map((name, row) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {weeks.map((week, w) => {
                  const cell = week[row] ?? null;
                  return (
                    <td key={w}>
                      {cell === null ? null : (
                        <button
                          type="button"
                          className="practice-day"
                          data-date={cell.date}
                          data-level={String(cell.level)}
                          aria-label={dayWords(cell.date, cell.minutes)}
                          aria-current={cell.date === today?.date ? "date" : undefined}
                          tabIndex={cell.date === resting ? 0 : -1}
                          onKeyDown={move}
                          onFocus={() => setStop(cell.date)}
                          onPointerEnter={() => setHover(cell.date)}
                          onPointerLeave={() => setHover(null)}
                        >
                          <span className="practice-day-ink" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="practice-heat-readout" data-part="day-readout">
        {readout === undefined ? "" : dayWords(readout.date, readout.minutes)}
      </p>
    </div>
  );
}
