import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SpeedTrainer } from "@gt/contracts";
import { Button, Go, inertWhen, Readout, Stepper, TextLink, Toggle, useLists } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { PickUpAgain } from "./Picker";
import { useSay } from "./Status";
import { minutesWords } from "./words";

const MINUS = "\u2212";
export const FASTEST = 400;
export const SLOWEST = 20;

/** How long a step button is held before it goes on by itself, and how often it steps then. */
const HOLD_MS = 450;
/** How long after the last change of the tempo it is said, so that a hold or a run of presses is one announcement. */
const SAY_AFTER_MS = 400;
const REPEAT_MS = 110;

/** Laps and bars in the words of the page: "2 laps", "1 lap", "4 bars". */
const lapsWords = (n: number): string => `${String(n)} lap${n === 1 ? "" : "s"}`;

const HELD_WHY = "practice-why-held";
const HELD_WHY_SHEET = "practice-why-held-sheet";
/** Why Start is held back: what is wrong with the drill stands on the page. */
const WHY = "This drill cannot be made yet. See the note on the page.";

const HOLD_HINT = "practice-hold-hint";
const RANGE_HINT = "practice-tempo-range";

/**
 * The transport (UX-04a rule 2): the same for every drill and in the same place, at the top of the rail under the name of
 * the page, where it stays while the choices under it scroll. What does not belong to starting and stopping is in More:
 * speeding up, the drill as a song and what was practiced.
 */
export function Transport(): ReactNode {
  const drill = usePractice((s) => s.drill);
  const thin = useLists();
  return (
    <section className="practice-transport" aria-label="Transport" data-part="transport">
      <StartStop />
      {drill.kind === "strumming" ? <BackToStart /> : null}
      <Tempo steps />
      <div className="practice-transport-row">
        <TapButton />
        {/* In the thin column the two short ones share a row, and each switch has one of its own. */}
        {thin ? <More /> : null}
        {/* The click drill is the click, and starts at once. */}
        {drill.kind === "click" ? null : <Switches />}
        {thin ? null : <More />}
        {drill.kind === "click" ? null : <SpeedSwitch />}
      </div>
      <Reached />
    </section>
  );
}

/** Start and Stop, on the page and on the space bar, and why it is held back when it is. */
export function StartStop(): ReactNode {
  const drill = usePractice((s) => s.drill);
  const running = usePractice((s) => s.playing !== null);
  const { practice, shell } = useCommands();
  const held = drill.problem !== null;
  // A progression goes on from the chord it was at; a short drill begins again.
  const pauses = drill.kind === "strumming";
  // The page says it large where the first chord goes; here it is for who does not see that.
  const empty = usePractice((s) => s.drill.kind === "strumming" && s.strumming.progression.presetId === "own" && s.strumming.progression.chords.length === 0);
  const tempo = usePractice((s) => s.tempo);
  const say = useSay();
  const toggle = (): void => {
    if (running) practice.stop();
    else if (!held) practice.start(drill.kind);
  };
  useEffect(() => {
    shell.setDrillKey(toggle);
    return () => shell.setDrillKey(null);
  });
  // Starting and stopping are said once, whoever or whatever did it (a timer ends a drill too).
  const was = useRef(running);
  useEffect(() => {
    if (was.current === running) return;
    was.current = running;
    // Only a change of running is said; the title and the tempo are read as they stand then.
    say(running ? `Started ${drill.title} at ${String(Math.round(tempo))} bpm` : pauses ? "Paused" : "Stopped");
  }, [running]);
  return (
    <>
      <Go
        large
        glyph={!running ? "play" : pauses ? "pause" : "stop"}
        aria-label={running ? `${pauses ? "Pause" : "Stop"} ${drill.title}` : `Start ${drill.title}`}
        aria-disabled={held && !running ? true : undefined}
        aria-describedby={held && !running ? HELD_WHY : undefined}
        onClick={toggle}
      >
        {!running ? "Start" : pauses ? "Pause" : "Stop"}
      </Go>
      {held && !running ? (
        <p className={empty ? "op-hidden" : "practice-why"} id={HELD_WHY} data-part="why-held">
          {empty ? "Add a chord first." : WHY}
        </p>
      ) : null}
    </>
  );
}

/** A progression from its first chord again, whether it sounds or waits. */
function BackToStart(): ReactNode {
  const { practice } = useCommands();
  const off = usePractice((s) => s.playing === null && s.strumming.progression.startAt === 0);
  return (
    <Button data-part="back" {...inertWhen(off, () => practice.goToChord(0))}>
      Back to start
    </Button>
  );
}

/** After a stop, the tempo it had climbed to, and the way to go on from there. */
function Reached(): ReactNode {
  const reached = usePractice((s) => s.reached);
  const kind = usePractice((s) => s.drill.kind);
  const { practice } = useCommands();
  if (reached === null) return null;
  return (
    <div className="practice-reached" data-part="reached">
      <p>{`Reached ${String(reached)} bpm. Go on from there?`}</p>
      <Go
        glyph="play"
        onClick={() => {
          practice.setTempo(reached);
          practice.start(kind);
        }}
      >
        {`Start at ${String(reached)}`}
      </Go>
    </div>
  );
}

export function TapButton({ label = "Tap" }: { readonly label?: string }): ReactNode {
  const { practice } = useCommands();
  return <Button onClick={(e) => practice.tap(e.timeStamp)}>{label}</Button>;
}

/** What is set once and left, in a sheet. */
function More(): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button aria-haspopup="dialog" data-part="more" onClick={() => setOpen(true)}>
        More
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="More">
        <Extras />
      </Sheet>
    </>
  );
}

/** What More holds: speeding up, the drill as a song (one that is a song has that beside its title), and what was practiced. */
export function Extras(): ReactNode {
  const minutes = usePractice((s) => s.log.todayMinutes);
  // The Metronome has the speed trainer on its page.
  const isClick = usePractice((s) => s.drill.kind === "click");
  const isSong = usePractice((s) => s.topic === "songs");
  return (
    <div className="practice-more">
      {isClick ? null : <SpeedSettings />}
      <div className="practice-kept">
        {isClick || isSong ? null : <OpenInPlay />}
        <PickUpAgain />
        <Readout caption="Today" className="practice-today">
          <span data-part="today">{minutesWords(minutes)}</span>
        </Readout>
        <TextLink href="#/progress">Progress</TextLink>
      </div>
    </div>
  );
}

/** Count-in and Click. */
function Switches(): ReactNode {
  const { practice } = useCommands();
  const countIn = usePractice((s) => s.countIn);
  const click = usePractice((s) => s.click);
  return (
    <>
      <Toggle label="Count-in" checked={countIn} onChange={practice.setCountIn} />
      <Toggle label="Click" checked={click} onChange={practice.setClick} />
    </>
  );
}

/** Open in Play: the drill as a piece in the player. A drill that cannot be made says why where it is pressed. */
function OpenInPlay(): ReactNode {
  const { practice } = useCommands();
  const problem = usePractice((s) => s.drill.problem);
  return (
    <>
      <Button
        data-part="open-in-play"
        aria-disabled={problem !== null ? true : undefined}
        aria-describedby={problem !== null ? HELD_WHY_SHEET : undefined}
        onClick={() => (problem !== null ? undefined : practice.openInPlayer())}
      >
        See it as a song
      </Button>
      {problem === null ? null : (
        <p className="practice-why" id={HELD_WHY_SHEET} data-part="why-held-sheet">
          {WHY}
        </p>
      )}
    </>
  );
}

/** The step buttons and the number: steps of 5, held for steps of 1, and the number can be typed. */
export function Tempo({ steps }: { readonly steps: boolean }): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const running = usePractice((s) => s.playing !== null);
  const inForce = usePracticeBeat((b) => b.tempo);
  const { practice } = useCommands();
  const say = useSay();
  const shown = Math.round(running ? inForce : tempo);
  const [draft, setDraft] = useState<string | null>(null);
  /** Escape leaves the box, and leaving it must not count what was typed. */
  const cancelled = useRef(false);
  const was = useRef(tempo);
  const drillId = usePractice((s) => s.drill.id);
  const drillWas = useRef(drillId);
  /** Set when the words about a typed tempo already told what it became. */
  const told = useRef(false);
  // The tempo is said once, a moment after the last change, so that a hold or a run of presses is one announcement;
  // it is said while a drill sounds too. Another drill brings its own tempo, which is said with the drill.
  useEffect(() => {
    const same = drillWas.current === drillId;
    drillWas.current = drillId;
    if (was.current === tempo) return;
    was.current = tempo;
    // Without steps it is in the box of the speed, whose field says the change.
    if (!same || !steps) return;
    if (told.current) {
      told.current = false;
      return;
    }
    const timer = window.setTimeout(() => say(`Tempo ${String(tempo)} bpm`), SAY_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [tempo, drillId, say, steps]);
  const latest = useRef(tempo);
  latest.current = tempo;
  const commit = (): void => {
    if (draft === null) return;
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    const n = Math.round(Number(draft.replace(",", ".")));
    setDraft(null);
    if (!Number.isFinite(n) || draft.trim() === "") {
      say(`That is not a tempo. Tempo stays ${String(Math.round(latest.current))} bpm.`);
      return;
    }
    const next = Math.min(FASTEST, Math.max(SLOWEST, n));
    if (next !== n) {
      // Said here, with what it became, and not again by the announcement of the change.
      say(`${String(n)} is too ${n > FASTEST ? "fast" : "slow"}. Tempo set to ${String(next)} bpm.`);
      told.current = next !== latest.current;
    }
    practice.setTempo(next);
  };
  const nudge = (by: number): void => {
    const next = Math.min(FASTEST, Math.max(SLOWEST, Math.round(latest.current) + by));
    practice.setTempo(next);
    setDraft(String(next));
  };
  return (
    <div className="practice-tempo-control" role="group" aria-label="Tempo">
      {steps ? <Step direction={-1} /> : null}
      <label className="practice-tempo-field">
        <input
          className="op-input practice-tempo-input"
          data-control="field"
          data-part="tempo"
          data-live=""
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label="Tempo in beats per minute"
          aria-describedby={RANGE_HINT}
          value={draft ?? String(shown)}
          onFocus={(e) => {
            e.currentTarget.select();
            setDraft(String(Math.round(tempo)));
          }}
          onChange={(e) => setDraft(e.target.value.replace(/[^\d.,]/g, "").slice(0, 3))}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
              e.currentTarget.blur();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              nudge((e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 5 : 1));
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
        />
        <span className="practice-bpm">bpm</span>
      </label>
      {steps ? <Step direction={1} /> : null}
      <span className="op-hidden" id={RANGE_HINT}>
        20 to 400 beats per minute
      </span>
      {steps ? (
        <span className="op-hidden" id={HOLD_HINT}>
          Hold for steps of 1 bpm.
        </span>
      ) : null}
    </div>
  );
}

/** A step of 5 for a press, and steps of 1 for as long as it is held. */
function Step({ direction }: { readonly direction: 1 | -1 }): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  const at = useRef(tempo);
  at.current = tempo;
  const timers = useRef<{ wait?: number; every?: number; held: boolean; down: boolean }>({ held: false, down: false });
  const clear = (): void => {
    window.clearTimeout(timers.current.wait);
    window.clearInterval(timers.current.every);
  };
  useEffect(() => clear, []);
  const release = (): void => {
    clear();
    if (timers.current.down) {
      timers.current.down = false;
      timers.current.held = false;
    }
  };
  const limit = direction === 1 ? FASTEST : SLOWEST;
  const off = direction === 1 ? tempo >= limit : tempo <= limit;
  const move = (by: number): void => {
    const next = Math.min(FASTEST, Math.max(SLOWEST, at.current + direction * by));
    at.current = next;
    practice.setTempo(next);
  };
  return (
    <Button
      aria-label={direction === 1 ? "+5 bpm faster" : `${MINUS}5 bpm slower`}
      aria-describedby={HOLD_HINT}
      aria-disabled={off ? true : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        timers.current.held = false;
        timers.current.down = true;
        clear();
        timers.current.wait = window.setTimeout(() => {
          timers.current.held = true;
          move(1);
          timers.current.every = window.setInterval(() => move(1), REPEAT_MS);
        }, HOLD_MS);
      }}
      onPointerUp={() => {
        timers.current.down = false;
        clear();
      }}
      // A press that ends outside the button, or is taken over (a scroll), sends no click: its hold must not make the next press count as the end of one.
      onPointerLeave={release}
      onPointerCancel={release}
      onClick={() => {
        // The press that ended a hold has stepped already.
        if (timers.current.held) {
          timers.current.held = false;
          return;
        }
        if (!off) move(5);
      }}
    >
      {direction === 1 ? "+5" : `${MINUS}5`}
    </Button>
  );
}

/** The speed trainer: what it is set to, in laps of the drill (bars of the click), and how to set it. A lap may be long or short: it begins at 5 bpm more every 4 bars, or every lap where that is longer. */
function useSpeed(): { trainer: SpeedTrainer | null; unit: "bars" | "laps"; lap: number; everyLaps: number; tempo: number; set: (next: { step: number; laps: number; target: number } | null) => void; toggle: (on: boolean) => void } {
  const trainer = usePractice((s) => s.metronome.trainer);
  const drill = usePractice((s) => s.drill);
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  const unit = drill.kind === "click" ? "bars" : "laps";
  const lap = drill.kind === "click" ? 1 : Math.max(1, drill.lapBars);
  const per = unit === "bars" ? 1 : lap;
  const first = Math.max(1, Math.ceil(FIRST_BARS / per));
  const everyLaps = trainer === null ? first : Math.max(1, Math.round(trainer.everyBars / per));
  const set = (next: { step: number; laps: number; target: number } | null): void => {
    practice.setTrainer(next === null ? null : { step: next.step, everyBars: next.laps * per, target: next.target });
  };
  return { trainer, unit, lap, everyLaps, tempo, set, toggle: (on) => set(on ? { step: 5, laps: first, target: Math.min(FASTEST, Math.round(tempo) + 30) } : null) };
}

/** Bars between two steps of the speed trainer as it is first turned on. */
const FIRST_BARS = 4;

/** Speed up, beside the other switches, with where it goes while it is on. Its numbers are in More. */
function SpeedSwitch(): ReactNode {
  const { trainer, tempo, toggle } = useSpeed();
  return (
    <div className="practice-speed-switch">
      <Toggle label="Speed up" checked={trainer !== null} state={trainer === null ? undefined : `${String(Math.round(tempo))} to ${String(trainer.target)}`} onChange={toggle} />
    </div>
  );
}

/** Speed up: on or off, and its numbers. */
export function SpeedSettings(): ReactNode {
  const { trainer, unit, lap, everyLaps, set, toggle } = useSpeed();
  return (
    <div className="practice-speed" data-part="speed-up">
          <Toggle
            label="Speed up"
            checked={trainer !== null}
            onChange={toggle}
          />
          {trainer === null ? null : (
            <>
              <Stepper label="Add" value={trainer.step} min={1} max={20} format={(n) => `${String(n)} bpm`} onChange={(step) => set({ step, laps: everyLaps, target: trainer.target })} />
              <Stepper
                label={unit === "bars" ? "Every" : "Every, in laps"}
                value={everyLaps}
                min={1}
                max={16}
                format={(n) => (unit === "bars" ? `${String(n)} bar${n === 1 ? "" : "s"}` : lapsWords(n))}
                onChange={(laps) => set({ step: trainer.step, laps, target: trainer.target })}
              />
              <Stepper label="Up to" value={trainer.target} min={SLOWEST} max={FASTEST} format={(n) => `${String(n)} bpm`} onChange={(target) => set({ step: trainer.step, laps: everyLaps, target })} />
              {unit === "laps" ? <p className="practice-hint">{`A lap of this drill is ${String(lap)} bar${lap === 1 ? "" : "s"}.`}</p> : null}
            </>
          )}
    </div>
  );
}
