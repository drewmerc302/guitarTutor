import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Heading, TextField } from "../../design";
import { dateWords } from "../../design/dates";
import { Example } from "../../parts";
import { useCommands, usePractice, type PracticeState } from "../../session";
import { Heatmap } from "./Heatmap";
import { useFieldError, useSay } from "./Status";
import { minutesWords } from "./words";

type LogState = PracticeState["log"];

/** Names offered while typing what was practiced, besides the ones already in the log. */
const FOCUSES = ["Scales", "Songs", "Chords", "Strumming", "Exercises"] as const;

/** How many sessions are listed until the rest is asked for: what is below them is not to be scrolled for. */
const FEW = 10;

/** The history: what the app logged by itself, today and the streaks, what was done in sixteen weeks, where the time went, and the notes to keep. */
export function History({ onStart }: { readonly onStart?: () => void }): ReactNode {
  const log = usePractice((s) => s.log);
  const best = usePractice((s) => s.best);
  const entries = usePractice((s) => s.history);
  const empty = log.todayMinutes === 0 && log.bestStreak === 0 && log.focus.length === 0 && log.heatmap.every((c) => c.minutes === 0) && entries.length === 0;
  return (
    <div className="practice-log">
      {empty ? (
        <div className="practice-empty-log" data-part="empty-log">
          <div className="practice-empty-text">
            <p className="practice-empty">Nothing to fill in: start any drill and it is logged by itself.</p>
            {onStart === undefined ? null : (
              <Button large onClick={onStart}>
                Start a drill
              </Button>
            )}
          </div>
          <Example of="an entry in the history">
            <div className="op-example-row">
              <span className="op-example-title">A minor pentatonic, box 1</span>
              <span className="op-example-fact">12 minutes</span>
              <span className="op-example-fact">80 to 92 bpm</span>
            </div>
          </Example>
        </div>
      ) : (
        <Stats log={log} />
      )}
      {entries.length === 0 ? null : <Entries entries={entries} />}
      <AddSession focuses={log.focus.map((f) => f.focus)} todayMinutes={log.todayMinutes} showUndo={!empty} />
      <NextNote note={log.nextNote} />
      {empty ? null : (
        <>
          <Heatmap cells={log.heatmap} />
          <div className="practice-log-lists">
            <Focus focus={log.focus} />
            <Best best={best} />
          </div>
        </>
      )}
    </div>
  );
}

/** One figure of the log: the number, and what it counts. */
function Stat({ part, label, n, one, many }: { readonly part: string; readonly label: string; readonly n: number; readonly one: string; readonly many: string }): ReactNode {
  return (
    <div className="practice-stat" data-part={part}>
      <p className="practice-stat-label">{label}</p>
      <p className="practice-stat-figure">
        <span className="practice-stat-n">{String(n)}</span>
        <span className="practice-stat-unit">{n === 1 ? ` ${one}` : ` ${many}`}</span>
      </p>
    </div>
  );
}

function Stats({ log }: { readonly log: LogState }): ReactNode {
  return (
    <div className="practice-stats">
      <Stat part="today" label="Today" n={log.todayMinutes} one="minute" many="minutes" />
      <Stat part="streak" label="Streak" n={log.streak} one="day" many="days" />
      <Stat part="best-streak" label="Best streak" n={log.bestStreak} one="day" many="days" />
    </div>
  );
}

/** A session by hand: minutes and what it was. Today can be taken out of the log again. */
function AddSession({ focuses, todayMinutes, showUndo }: { readonly focuses: readonly string[]; readonly todayMinutes: number; readonly showUndo: boolean }): ReactNode {
  const { practice } = useCommands();
  const say = useSay();
  const [minutes, setMinutes] = useState("");
  const [focus, setFocus] = useState("");
  const minutesBox = useRef<HTMLInputElement>(null);
  const focusBox = useRef<HTMLInputElement>(null);
  const minutesWrong = useFieldError();
  const focusWrong = useFieldError();
  const list = useId();
  const names = [...new Set([...focuses, ...FOCUSES])];
  const submit = (): void => {
    const n = Number(minutes.replace(",", "."));
    const r = practice.logSession(n, focus);
    // What was said before stays until the new words replace it, so that the same words twice are a change.
    if (r.ok) {
      minutesWrong.clear();
      focusWrong.clear();
      say(`${minutesWords(Math.round(n))} of ${focus.trim()} logged.`);
      setMinutes("");
      setFocus("");
    } else if (r.field === "minutes") {
      focusWrong.clear();
      minutesWrong.show(r.message);
      minutesBox.current?.focus();
    } else if (r.field === "focus") {
      minutesWrong.clear();
      focusWrong.show(r.message);
      focusBox.current?.focus();
    }
  };
  return (
    <div className="practice-add">
      <form
        className="practice-add-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="practice-add-minutes">
          <TextField
            ref={minutesBox}
            label="Minutes"
            hint="Required"
            required
            inputMode="numeric"
            autoComplete="off"
            value={minutes}
            error={minutesWrong.text}
            onChange={(value) => {
              setMinutes(value);
              minutesWrong.clear();
            }}
          />
        </div>
        <div className="practice-add-focus">
          <TextField
            ref={focusBox}
            label="What you worked on"
            hint="Required"
            required
            list={list}
            autoComplete="off"
            value={focus}
            error={focusWrong.text}
            onChange={(value) => {
              setFocus(value);
              focusWrong.clear();
            }}
          />
          <datalist id={list}>
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        <Button type="submit">
          Log a session
        </Button>
      </form>
      {showUndo ? (
        <Button
          disabled={todayMinutes === 0}
          onClick={() => {
            // The button goes dead once today is empty: the cursor goes to the first box, where the next session is typed.
            minutesBox.current?.focus();
            const r = practice.undoToday();
            say(r.ok ? "Today is taken out of the log." : r.message);
          }}
        >
          Take today out of the log
        </Button>
      ) : null}
    </div>
  );
}

/** The note to yourself for next time. It is kept as it is typed. */
function NextNote({ note }: { readonly note: string | null }): ReactNode {
  const { practice } = useCommands();
  const [draft, setDraft] = useState(note ?? "");
  // What is kept has no spaces at its ends: those that are being typed stay.
  useEffect(() => setDraft((d) => (d.trim() === (note ?? "") ? d : (note ?? ""))), [note]);
  return (
    <form
      className="practice-note"
      onSubmit={(e) => {
        e.preventDefault();
      }}
    >
      <TextField label="Note for next time" hint="It is shown at the top when you come back." autoComplete="off"
        value={draft}
        onChange={(value) => {
          setDraft(value);
          practice.setNextSessionNote(value);
        }}
      />
    </form>
  );
}

/** What was practiced, newest first. The app writes each of these by itself; any of them can be taken out. */
function Entries({ entries }: { readonly entries: PracticeState["history"] }): ReactNode {
  const { practice } = useCommands();
  const say = useSay();
  const [all, setAll] = useState(false);
  return (
    <section className="practice-list practice-entries" data-part="entries">
      <Heading level={2} size={24}>
        Sessions
      </Heading>
      <ul>
        {(all ? entries : entries.slice(0, FEW)).map((e) => (
          <li key={e.id} data-part="entry">
            <span className="practice-entry-words">
              <bdi className="practice-entry-title">{e.title}</bdi>
              <span>{`, ${dateWords(e.date, true)}, ${minutesWords(e.minutes)}`}</span>
              {e.from === null || e.to === null ? null : <span>{e.from === e.to ? `, at ${String(e.from)} bpm` : `, ${String(e.from)} to ${String(e.to)} bpm`}</span>}
              {e.byHand ? <span>, added by hand</span> : null}
            </span>
            <Button
              aria-label={`Delete: ${e.title}, ${dateWords(e.date, true)}, ${minutesWords(e.minutes)}`}
              onClick={() => {
                const r = practice.deleteEntry(e.id);
                say(r.ok ? `Deleted ${e.title}.` : r.message);
              }}
            >
              Delete
            </Button>
          </li>
        ))}
      </ul>
      {entries.length <= FEW ? null : <Button onClick={() => setAll(!all)}>{all ? `Show the last ${String(FEW)}` : `Show all ${String(entries.length)} sessions`}</Button>}
    </section>
  );
}

function Focus({ focus }: { readonly focus: LogState["focus"] }): ReactNode {
  const most = Math.max(1, ...focus.map((f) => f.minutes));
  return (
    <section className="practice-list" data-part="focus">
      <Heading level={2} size={24}>
        Time per focus
      </Heading>
      <ul>
        {focus.map((f) => (
          <li key={f.focus}>
            <span>
              <bdi>{f.focus}</bdi>
              <span className="practice-focus-rest">{`: ${minutesWords(f.minutes)}`}</span>
            </span>
            <span className="practice-bar" aria-hidden="true" style={{ width: `${String(Math.max(2, Math.round((100 * f.minutes) / most)))}%` }} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Best({ best }: { readonly best: PracticeState["best"] }): ReactNode {
  return (
    <section className="practice-list" data-part="best">
      <Heading level={2} size={24}>
        Best tempo
      </Heading>
      {best.length === 0 ? (
        <p>Play something in the player and its best tempo shows here.</p>
      ) : (
        <ul className="practice-best">
          {best.map((b) => (
            <li key={b.id}>
              <bdi>{b.title}</bdi>
              <span className="practice-best-bpm">{`: ${String(b.bestBpm)} bpm`}</span>
              {b.lastPlayed === null ? null : <span>{`, last played ${dateWords(b.lastPlayed, true)}`}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
