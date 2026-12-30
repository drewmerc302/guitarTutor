import { useId, type ReactNode } from "react";
import { Button, TextLink } from "../../design";
import { dateWords } from "../../design/dates";
import { safeText } from "../../design/text";
import { useCommands, usePractice } from "../../session";
import { lastDay, monthFrom, monthName, monthOf, totalOfMonth } from "./calendar";
import { NoteLine } from "./NoteLine";
import { bpmWords, timeWords } from "./words";

/** How many things of the last day are named: the rest are on the Progress page. */
const SHOWN = 5;

/** What was practiced on the last day there was any, each thing a press away; under it the note for next time, the months, and the way to Progress. */
export function LastTime(): ReactNode {
  const { days, history, today } = usePractice((s) => s);
  const { practice } = useCommands();
  const base = useId();
  const date = lastDay(days);
  if (date === null) return null;
  const things = history.filter((e) => e.date === date);
  const month = monthOf(today);
  const months = [month, monthFrom(month, -1)].map((m) => `${timeWords(totalOfMonth(days, m).minutes)} in ${monthName(m)}`).join(", ");
  return (
    <>
      <div className="hub-again" role="group" aria-labelledby={base} data-part="last-time">
        <p id={base}>
          Last time <span className="hub-when">{`${dateWords(date, true)}, ${timeWords(days[date] ?? 0)}`}</span>
        </p>
        {things.slice(0, SHOWN).map((e) =>
          e.opens ? (
            <Button key={e.id} onClick={() => practice.openEntry(e.id)}>
              <bdi className="hub-again-name">{safeText(e.title, 60)}</bdi>
              {e.to === null ? null : <span className="hub-again-tempo">{bpmWords(e.to)}</span>}
            </Button>
          ) : (
            <bdi key={e.id} className="hub-gone">
              {safeText(e.title, 60)}
            </bdi>
          ),
        )}
        {things.length > SHOWN ? <span className="hub-when">{`and ${String(things.length - SHOWN)} more`}</span> : null}
      </div>
      <div className="hub-again hub-note">
        <NoteLine offer />
        <span className="hub-when">{months}</span>
        <TextLink href="#/progress">Progress</TextLink>
      </div>
    </>
  );
}
