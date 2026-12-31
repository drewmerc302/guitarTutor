import type { IsoDate } from "@gt/contracts";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Heading, TextField } from "../../design";
import { dateWords } from "../../design/dates";
import { safeText } from "../../design/text";
import { Sheet } from "../../parts";
import { PracticePicture, progressSeen, useCommands, usePractice, useProgressSeen, type PracticeState } from "../../session";
import { dayByKey, monthDays, monthFrom, monthName, monthOf, tempoPoints, totalOf, totalOfMonth, weekStart, type IsoMonth, type Total } from "./calendar";
import { progressExample } from "./progressExample";
import { SaidProvider, StatusLine, useFieldError, useSay } from "./Status";
import { bpmWords, dayWords, minutesWords, timeWords } from "./words";
import "./practice.css";

/** Names offered while typing what was practiced, besides those already in the log. */
const FOCUSES = ["Scales", "Songs", "Chords", "Strumming", "Exercises"] as const;
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
/** Tempos listed until the rest is asked for: as many as stand beside the calendar. */
const FEW = 10;

const daysWords = (n: number): string => `${String(n)} ${n === 1 ? "day" : "days"}`;

/** Progress: the time that went into it, a month of days that open to what was practiced, and how the tempo of each thing went. */
export function ProgressPage(): ReactNode {
  return (
    <SaidProvider>
      <StatusLine />
      <div className="practice-page" data-screen="practice" data-view="progress">
        <Progress />
      </div>
    </SaidProvider>
  );
}

export function Progress(): ReactNode {
  const head = useRef<HTMLElement>(null);
  const empty = usePractice((s) => Object.keys(s.days).length === 0);
  const first = useProgressSeen() === "no" && empty;
  const clear = (): void => {
    progressSeen.set("yes");
    // The button goes with the example.
    const title = head.current?.querySelector("h1");
    if (title == null) return;
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
  };
  return (
    <div className="progress">
      <header ref={head} className="progress-head">
        <Heading level={1} size={36}>
          Progress
        </Heading>
      </header>
      {first ? <FirstVisit onClear={clear} /> : <Kept />}
    </div>
  );
}

/** What the page tracks, by the numbers they have in the example. */
const TRACKED = ["How long you practice", "Which days, and what you did on each", "How much faster you get"] as const;

/** Before anything was practiced, once: the page as it is after two months, with what it tracks. It goes when it is cleared, or when the page is left. */
function FirstVisit({ onClear }: { onClear(): void }): ReactNode {
  const today = usePractice((s) => s.today);
  const part = useMemo(() => progressExample(today), [today]);
  useEffect(
    () => () => {
      if (!window.location.hash.startsWith("#/progress")) progressSeen.set("yes");
    },
    [],
  );
  return (
    <>
      <section className="progress-first" data-part="progress-first" aria-label="What Progress tracks">
        <div>
          <Heading level={2} size={24}>
            Your practice is tracked here automatically
          </Heading>
          <ol className="progress-tracked">
            {TRACKED.map((what) => (
              <li key={what}>{what}</li>
            ))}
          </ol>
          <p>Below is an example of two months. Yours starts the first time you practice anything for a minute.</p>
        </div>
        <Button onClick={onClear}>Got it, clear the example</Button>
      </section>
      <div className="progress-example" data-part="example" aria-hidden="true" inert>
        <PracticePicture part={part}>
          <Kept />
        </PracticePicture>
      </div>
    </>
  );
}

/** The log itself. */
function Kept(): ReactNode {
  const { days, today, log, tempos } = usePractice((s) => s);
  const [day, setDay] = useState<IsoDate>(today);
  const empty = Object.keys(days).length === 0;
  const month = monthOf(today);
  const before = monthFrom(month, -1);
  return (
    <>
      <div className="progress-figures">
        <Figure part="today" label="Today" total={{ minutes: log.todayMinutes, days: 1 }} under={log.streak > 1 ? `${daysWords(log.streak)} in a row` : ""} />
        <Figure part="week" label="This week" total={totalOf(days, weekStart(today), today)} />
        <Figure part="month" label={monthName(month)} total={totalOfMonth(days, month)} />
        <Figure part="month-before" label={monthName(before)} total={totalOfMonth(days, before)} />
        <NextNote note={log.nextNote} />
      </div>
      <div className="progress-columns">
        <section className="progress-days" aria-label="Days">
          <Calendar day={day} onDay={setDay} />
          <Day key={day} day={day} />
        </section>
        {empty ? <Nothing /> : <Tempos tempos={tempos} />}
      </div>
    </>
  );
}

/** One figure: the time, what it is the time of, and on how many days. */
function Figure({ part, label, total, under = daysWords(total.days) }: { readonly part: string; readonly label: string; readonly total: Total; readonly under?: string }): ReactNode {
  return (
    <div className="progress-figure" data-part={part}>
      <p className="progress-label">{label}</p>
      <p className="progress-time">{timeWords(total.minutes)}</p>
      <p className="progress-under">{under}</p>
    </div>
  );
}

/** The note to yourself for next time. It is kept as it is typed. */
function NextNote({ note }: { readonly note: string | null }): ReactNode {
  const { practice } = useCommands();
  // What is kept has no spaces at its ends: those that are being typed stay.
  const [draft, setDraft] = useState(note ?? "");
  const shown = draft.trim() === (note ?? "") ? draft : (note ?? "");
  return (
    <div className="progress-note">
      <TextField
        label="Note for next time"
        autoComplete="off"
        value={shown}
        onChange={(value) => {
          setDraft(value);
          practice.setNextSessionNote(value);
        }}
      />
    </div>
  );
}

/** A month at a time, the minutes in each day; the one that is chosen opens under it. */
function Calendar({ day, onDay }: { readonly day: IsoDate; onDay(day: IsoDate): void }): ReactNode {
  const { days, today } = usePractice((s) => s);
  const [month, setMonth] = useState<IsoMonth>(monthOf(day));
  const grid = useRef<HTMLDivElement>(null);
  const cells = monthDays(month);
  const title = `${monthName(month)} ${month.slice(0, 4)}`;
  const first = Object.keys(days).sort()[0] as IsoDate | undefined;
  /** The one day the Tab key arrives on. */
  const stop = monthOf(day) === month ? day : (`${month}-01` as IsoDate);
  const move = (e: KeyboardEvent<HTMLButtonElement>, from: IsoDate): void => {
    const to = e.altKey || e.ctrlKey || e.metaKey ? null : dayByKey(from, e.key);
    if (to === null) return;
    e.preventDefault();
    grid.current?.querySelector<HTMLElement>(`[data-date="${to}"]:enabled`)?.focus();
  };
  return (
    <>
      <div className="progress-title">
        <Heading level={2} size={24}>
          {title}
        </Heading>
        <span className="progress-under">Minutes a day</span>
        <Button disabled={first === undefined || monthOf(first) >= month} onClick={() => setMonth(monthFrom(month, -1))}>
          Earlier
        </Button>
        <Button disabled={month >= monthOf(today)} onClick={() => setMonth(monthFrom(month, 1))}>
          Later
        </Button>
      </div>
      <div ref={grid} className="progress-calendar" role="group" aria-label={`${title}, a button for each day`} data-part="calendar">
        {WEEKDAYS.map((name) => (
          <span key={name} className="progress-weekday" aria-hidden="true">
            {name}
          </span>
        ))}
        {cells.map((date, i) => {
          if (date === null) return <span key={i} />;
          const minutes = Math.round(days[date] ?? 0);
          return (
            <button
              key={date}
              type="button"
              className="progress-day"
              data-date={date}
              data-level={minutes === 0 ? 0 : minutes < 20 ? 1 : minutes < 40 ? 2 : 3}
              aria-label={dayWords(date, minutes)}
              aria-current={date === today ? "date" : undefined}
              aria-pressed={date === day}
              disabled={date > today}
              tabIndex={date === stop ? 0 : -1}
              onKeyDown={(e) => move(e, date)}
              onClick={() => onDay(date)}
            >
              <span className="progress-day-number">{Number(date.slice(8))}</span>
              {minutes === 0 ? null : <span className="progress-day-minutes">{minutes}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

/** What was practiced on one day. A session can be added to it, and any can be taken out. */
function Day({ day }: { readonly day: IsoDate }): ReactNode {
  const minutes = usePractice((s) => s.days[day] ?? 0);
  const history = usePractice((s) => s.history);
  const { practice } = useCommands();
  const say = useSay();
  const [changing, setChanging] = useState(false);
  const [adding, setAdding] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const entries = history.filter((e) => e.date === day);
  return (
    <div data-part="day">
      <div className="progress-title">
        <Heading level={3} size={24}>
          {dateWords(day, true)}
        </Heading>
        <span className="progress-under">{minutes > 0 ? minutesWords(minutes) : "No practice"}</span>
        <Button aria-haspopup="dialog" onClick={() => setAdding(true)}>
          Log a session
        </Button>
        {entries.length === 0 ? null : (
          <Button ref={change} aria-label={changing ? "Done" : "Change the sessions of this day"} onClick={() => setChanging(!changing)}>
            {changing ? "Done" : "Change"}
          </Button>
        )}
      </div>
      <ul className="progress-sessions">
        {entries.map((e) => (
          <li key={e.id} data-part="entry">
            <Name title={e.title} opens={e.opens} entry={e.id} />
            <span className="progress-minutes">{`${String(Math.round(e.minutes))} min`}</span>
            {changing ? (
              <Button
                aria-label={`Delete ${e.title}, ${minutesWords(e.minutes)}`}
                onClick={() => {
                  // The button goes with its row.
                  change.current?.focus();
                  const r = practice.deleteEntry(e.id);
                  say(r.ok ? `Deleted ${e.title}.` : r.message);
                }}
              >
                Delete
              </Button>
            ) : (
              <span className="progress-tempo">{e.from === null || e.to === null ? "" : e.from === e.to ? bpmWords(e.to) : `${String(e.from)} to ${bpmWords(e.to)}`}</span>
            )}
          </li>
        ))}
      </ul>
      <Sheet open={adding} onClose={() => setAdding(false)} title="Log a session">
        <LogForm day={day} onDone={() => setAdding(false)} />
      </Sheet>
    </div>
  );
}

/** What was practiced: a link that opens it, or its name when it is not there any more. */
function Name({ title, opens, entry }: { readonly title: string; readonly opens: boolean; readonly entry: string }): ReactNode {
  const { practice } = useCommands();
  const name = <bdi>{safeText(title, 80)}</bdi>;
  if (!opens) return <span className="progress-name">{name}</span>;
  return (
    <button type="button" className="op-link progress-name" data-control="link" onClick={() => practice.openEntry(entry)}>
      <span className="op-link-text">{name}</span>
    </button>
  );
}

/** A session by hand: what the app did not hear, such as a lesson. */
function LogForm({ day, onDone }: { readonly day: IsoDate; onDone(): void }): ReactNode {
  const { practice } = useCommands();
  const say = useSay();
  const known = usePractice((s) => s.log.focus);
  const [minutes, setMinutes] = useState("");
  const [focus, setFocus] = useState("");
  const minutesBox = useRef<HTMLInputElement>(null);
  const focusBox = useRef<HTMLInputElement>(null);
  const minutesWrong = useFieldError();
  const focusWrong = useFieldError();
  const list = useId();
  const names = [...new Set([...known.map((f) => f.focus), ...FOCUSES])];
  const submit = (): void => {
    const n = Number(minutes.replace(",", "."));
    const r = practice.logSession(n, focus, day);
    minutesWrong.clear();
    focusWrong.clear();
    if (r.ok) {
      say(`${minutesWords(n)} of ${focus.trim()} logged.`);
      onDone();
    } else if (r.field === "focus") {
      focusWrong.show(r.message);
      focusBox.current?.focus();
    } else {
      minutesWrong.show(r.message);
      minutesBox.current?.focus();
    }
  };
  return (
    <form
      className="progress-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p>
        On <strong>{dateWords(day, true)}</strong>. For another day, close this and press that day first.
      </p>
      <TextField ref={minutesBox} label="Minutes" required inputMode="numeric" autoComplete="off" value={minutes} error={minutesWrong.text} onChange={setMinutes} />
      <TextField ref={focusBox} label="What you worked on" required list={list} autoComplete="off" value={focus} error={focusWrong.text} onChange={setFocus} />
      <datalist id={list}>
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Button type="submit">Log it</Button>
    </form>
  );
}

const [LINE_WIDTH, LINE_HEIGHT] = [110, 24];

/** How the tempo of everything went, the first day to the last, what was practiced last first. */
function Tempos({ tempos }: { readonly tempos: PracticeState["tempos"] }): ReactNode {
  const [all, setAll] = useState(false);
  return (
    <section data-part="tempos">
      <div className="progress-title">
        <Heading level={2} size={24}>
          Tempo, first time to now
        </Heading>
        <span className="progress-under">Last practiced first</span>
      </div>
      {tempos.length === 0 ? <p>Practice anything for a minute and its tempo shows here.</p> : null}
      <ul className="progress-tempos">
        {(all ? tempos : tempos.slice(0, FEW)).map((t) => {
          const [first = 0, now = 0] = [t.tempos[0], t.tempos.at(-1)];
          const points = tempoPoints(t.tempos, LINE_WIDTH, LINE_HEIGHT);
          const gain = now - first;
          return (
            <li key={t.entry}>
              <Name title={t.title} opens={t.opens} entry={t.entry} />
              <svg className="progress-line" viewBox={`-5 -5 ${String(LINE_WIDTH + 10)} ${String(LINE_HEIGHT + 10)}`} aria-hidden="true">
                <polyline points={points.map((p) => `${String(p.x)},${String(p.y)}`).join(" ")} />
                {points.map((p, i) => (
                  <circle key={i} cx={p.x} cy={p.y} r={i === points.length - 1 ? 4.5 : 2.5} />
                ))}
              </svg>
              <span className="progress-from">
                {t.tempos.length === 1 ? null : `${String(first)} to `}
                <strong>{now}</strong> bpm
              </span>
              <span className="progress-gain">{t.tempos.length === 1 ? "once" : gain === 0 ? "same" : gain > 0 ? `+${String(gain)}` : `\u2212${String(-gain)}`}</span>
              <span className="progress-last">{dateWords(t.last)}</span>
            </li>
          );
        })}
      </ul>
      {tempos.length <= FEW ? null : <Button onClick={() => setAll(!all)}>{all ? `Show the last ${String(FEW)}` : `Show all ${String(tempos.length)}`}</Button>}
    </section>
  );
}

/** Before anything was practiced: that there is nothing to fill in, and where to begin. */
function Nothing(): ReactNode {
  return (
    <section className="progress-nothing" data-part="empty-log">
      <p>Nothing to fill in: practice anything for a minute and it is logged by itself.</p>
      <a className="op-button op-command" data-control="command" href="#/practice">
        Choose something to practice
      </a>
    </section>
  );
}
