import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, FieldButton, Go, Stepper, Toggle } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, usePracticeBeat, useShell } from "../../session";
import { useSay } from "./Status";

const MINUS = "\u2212";
const FASTEST = 400;
const SLOWEST = 20;

/** How long a step button is held before it goes on by itself, and how often it steps then. */
const HOLD_MS = 450;
const REPEAT_MS = 110;

/** Laps and bars in the words of the page: "2 laps", "1 lap", "4 bars". */
const lapsWords = (n: number): string => `${String(n)} lap${n === 1 ? "" : "s"}`;

/**
 * Speed up by itself, in words: "off", or "+4 bpm every 2 laps". The trainer counts bars; a lap of a drill is its
 * bars, so a trainer that does not fit whole laps is said in bars.
 */
export function trainerWords(trainer: { step: number; everyBars: number } | null, lapBars: number, unit: "laps" | "bars"): string {
  if (trainer === null) return "off";
  if (unit === "bars" || trainer.everyBars % lapBars !== 0) return `+${String(trainer.step)} bpm every ${String(trainer.everyBars)} bar${trainer.everyBars === 1 ? "" : "s"}`;
  return `+${String(trainer.step)} bpm every ${lapsWords(trainer.everyBars / lapBars)}`;
}

/**
 * The transport (UX-04a rule 2): the same for every drill and in the same place. A control that does not apply to the
 * drill is disabled where it is, never taken away.
 */
export function Transport(): ReactNode {
  const drill = usePractice((s) => s.drill);
  const running = usePractice((s) => s.playing !== null);
  const wanted = usePractice((s) => s.startFocus);
  const { practice } = useCommands();
  // The shell puts the focus on the heading of a screen it has moved to; Start takes it from there, once the shell has.
  const arrived = useShell((s) => s.screen === "practice");
  const start = useRef<HTMLButtonElement>(null);
  const held = drill.problem !== null;
  // A phone lying down has no height to spare: Start, the tempo and More are one row.
  const landscape = useShell((s) => s.layout === "hand-landscape");
  // Practice this in Explore: Start is where the focus goes, so that one press plays it.
  useEffect(() => {
    if (!wanted || !arrived) return;
    start.current?.focus();
    practice.startFocused();
  }, [wanted, arrived, practice]);
  return (
    <section className="practice-transport" aria-label="Transport" data-part="transport">
      <div className="practice-transport-main">
        <Go
          ref={start}
          large
          glyph={running ? "stop" : "play"}
          aria-label={running ? `Stop ${drill.title}` : `Start ${drill.title}`}
          aria-disabled={held && !running ? true : undefined}
          onClick={() => {
            if (running) practice.stop();
            else if (!held) practice.start(drill.kind);
          }}
        >
          {running ? "Stop" : "Start"}
        </Go>
        <Tempo />
        <Button onClick={(e) => practice.tap(e.timeStamp)}>
          Tap
        </Button>
      </div>
      {landscape ? (
        <More />
      ) : (
        <div className="practice-transport-more">
          <SpeedUp />
          <Switches />
        </div>
      )}
    </section>
  );
}

/** The rest of the transport, in a sheet, where the window is too low for a second row. */
function More(): ReactNode {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button aria-haspopup="dialog" onClick={() => setOpen(true)}>
        More
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="More" from="bottom">
        <div className="practice-more">
          <SpeedUp />
          <Switches />
        </div>
      </Sheet>
    </>
  );
}

/** Count-in, Click and Open in Play: always there. Open in Play is the same control for every kind of drill (UX-12i). */
function Switches(): ReactNode {
  const { practice } = useCommands();
  const kind = usePractice((s) => s.drill.kind);
  const countIn = usePractice((s) => s.countIn);
  const click = usePractice((s) => s.click);
  const problem = usePractice((s) => s.drill.problem);
  const isClick = kind === "click";
  return (
    <div className="practice-switches">
      <Toggle label="Count-in" checked={countIn} disabled={isClick} onChange={practice.setCountIn} />
      <Toggle label="Click" checked={isClick ? false : click} state={isClick ? "the drill" : undefined} disabled={isClick} onChange={practice.setClick} />
      <Button aria-disabled={isClick || problem !== null ? true : undefined} onClick={() => (isClick || problem !== null ? undefined : practice.openInPlayer())}>
        Open in Play
      </Button>
    </div>
  );
}

/** The step buttons and the number: steps of 5, held for steps of 1, and the number can be typed. */
function Tempo(): ReactNode {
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
  // A tempo changed while nothing sounds is said once; while something does, a reader would only talk over the clicks.
  useEffect(() => {
    if (was.current !== tempo && !running) say(`Tempo ${String(tempo)} bpm`);
    was.current = tempo;
  }, [tempo, running, say]);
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
    if (Number.isFinite(n) && draft.trim() !== "") practice.setTempo(Math.min(FASTEST, Math.max(SLOWEST, n)));
  };
  return (
    <div className="practice-tempo-control" role="group" aria-label="Tempo">
      <Step direction={-1} />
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
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancelled.current = true;
              e.currentTarget.blur();
            }
          }}
        />
        <span className="practice-bpm">bpm</span>
      </label>
      <Step direction={1} />
    </div>
  );
}

/** A step of 5 for a press, and steps of 1 for as long as it is held. */
function Step({ direction }: { readonly direction: 1 | -1 }): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  const at = useRef(tempo);
  at.current = tempo;
  const timers = useRef<{ wait?: number; every?: number; held: boolean }>({ held: false });
  const clear = (): void => {
    window.clearTimeout(timers.current.wait);
    window.clearInterval(timers.current.every);
  };
  useEffect(() => clear, []);
  const limit = direction === 1 ? FASTEST : SLOWEST;
  const off = direction === 1 ? tempo >= limit : tempo <= limit;
  const move = (by: number): void => {
    const next = Math.min(FASTEST, Math.max(SLOWEST, at.current + direction * by));
    at.current = next;
    practice.setTempo(next);
  };
  return (
    <Button
      aria-label={`${direction === 1 ? "5 bpm faster" : "5 bpm slower"}; hold for 1 bpm steps`}
      aria-disabled={off ? true : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        timers.current.held = false;
        clear();
        timers.current.wait = window.setTimeout(() => {
          timers.current.held = true;
          move(1);
          timers.current.every = window.setInterval(() => move(1), REPEAT_MS);
        }, HOLD_MS);
      }}
      onPointerUp={clear}
      onPointerLeave={clear}
      onPointerCancel={clear}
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

/** Speed up by itself: its setting in words, and its numbers when it is pressed. */
function SpeedUp(): ReactNode {
  const trainer = usePractice((s) => s.metronome.trainer);
  const drill = usePractice((s) => s.drill);
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  const [open, setOpen] = useState(false);
  const unit = drill.kind === "click" ? "bars" : "laps";
  const lap = drill.kind === "click" ? 1 : Math.max(1, drill.lapBars);
  const per = unit === "bars" ? 1 : lap;
  const everyLaps = trainer === null ? 2 : Math.max(1, Math.round(trainer.everyBars / per));
  const set = (next: { step: number; laps: number; target: number } | null): void => {
    practice.setTrainer(next === null ? null : { step: next.step, everyBars: next.laps * per, target: next.target });
  };
  const words = trainerWords(trainer, per, unit);
  return (
    <>
      <FieldButton
        caption="Speed up by itself"
        value={words}
        aria-haspopup="dialog"
        aria-label={`Speed up by itself: ${words}`}
        data-part="speed-up"
        onClick={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title="Speed up by itself" from="bottom">
        <div className="practice-speed">
          <Toggle
            label="Speed up by itself"
            checked={trainer !== null}
            onChange={(on) => set(on ? { step: 5, laps: 2, target: Math.min(FASTEST, tempo + 30) } : null)}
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
      </Sheet>
    </>
  );
}
