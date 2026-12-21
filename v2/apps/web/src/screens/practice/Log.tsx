import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Heading, TextField } from "../../design";
import { useCommands, usePractice, type PracticeState } from "../../session";
import { Heatmap } from "./Heatmap";
import { dateWords, minutesWords } from "./words";

type LogState = PracticeState["log"];

/** Names offered while typing what was practised, besides the ones already in the log. */
const FOCUSES = ["Scales", "Songs", "Chords", "Strumming", "Exercises"] as const;

/** The practice log: today and the streaks, what was done in sixteen weeks, where the time went, and the notes to keep. */
export function Log(): ReactNode {
  const log = usePractice((s) => s.log);
  const best = usePractice((s) => s.best);
  const empty = log.todayMinutes === 0 && log.bestStreak === 0 && log.focus.length === 0 && log.heatmap.every((c) => c.minutes === 0);
  return (
    <div className="practice-log">
      {empty ? (
        <p className="practice-empty" data-part="empty-log">
          Nothing logged yet. Add the minutes you practised and what you worked on.
        </p>
      ) : (
        <Stats log={log} />
      )}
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
  const [minutes, setMinutes] = useState("");
  const [focus, setFocus] = useState("");
  const list = useId();
  const names = [...new Set([...focuses, ...FOCUSES])];
  return (
    <div className="practice-add">
      <form
        className="practice-add-form"
        onSubmit={(e) => {
          e.preventDefault();
          const r = practice.logSession(Number(minutes.replace(",", ".")), focus);
          if (r.ok) {
            setMinutes("");
            setFocus("");
          }
        }}
      >
        <div className="practice-add-minutes">
          <TextField label="Minutes" inputMode="numeric" autoComplete="off" value={minutes} onChange={setMinutes} />
        </div>
        <div className="practice-add-focus">
          <TextField label="What you worked on" list={list} autoComplete="off" value={focus} onChange={setFocus} />
          <datalist id={list}>
            {names.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </div>
        <Button kind="solid" type="submit">
          Log a session
        </Button>
      </form>
      {showUndo ? (
        <Button disabled={todayMinutes === 0} onClick={() => practice.undoToday()}>
          Take today out of the log
        </Button>
      ) : null}
    </div>
  );
}

/** The note to yourself for next time. It counts from Enter or on leaving the box. */
function NextNote({ note }: { readonly note: string | null }): ReactNode {
  const { practice } = useCommands();
  const [draft, setDraft] = useState(note ?? "");
  useEffect(() => setDraft(note ?? ""), [note]);
  const commit = (): void => {
    if (draft.trim() !== (note ?? "")) practice.setNextSessionNote(draft);
  };
  return (
    <form
      className="practice-note"
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <TextField label="Note for next time" hint="It is shown at the top when you come back." autoComplete="off" value={draft} onChange={setDraft} onBlur={commit} />
    </form>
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
            <span>{`${f.focus}: ${minutesWords(f.minutes)}`}</span>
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
              <span>{b.title}</span>
              <span className="practice-best-bpm">{`: ${String(b.bestBpm)} bpm`}</span>
              {b.lastPlayed === null ? null : <span>{`, last played ${dateWords(b.lastPlayed)}`}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
