import type { SilentBars, SpeedTrainer, Subdivision } from "@gt/contracts";
import type { ReactNode } from "react";
import { Checkbox, Choice, Heading, Range, Stepper } from "../../design";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { AccentGrid } from "./AccentGrid";
import { SUBDIVISION_LABELS, clockWords, minutesWords } from "./words";

const SUBDIVISIONS: readonly { value: Subdivision; label: string }[] = ([1, 2, 3, 4, 5, 6, 8] as const).map((value) => ({ value, label: SUBDIVISION_LABELS[value] }));

/** The timer's usual lengths, in seconds; 0 is none. */
const TIMERS = [0, 300, 600, 1200, 1800] as const;

const bars = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;
const bpm = (n: number): string => `${String(n)} bpm`;

/** The metronome: where it is, the bar as buttons, how it is counted, and the three ways to practise with it. */
export function Metronome(): ReactNode {
  const metronome = usePractice((s) => s.metronome);
  const tempo = usePractice((s) => s.tempo);
  const { practice } = useCommands();
  return (
    <div className="practice-metronome">
      <Readout />
      <AccentGrid />
      <div className="practice-count">
        <Stepper label="Beats in a bar" value={metronome.beatsPerBar} min={1} max={16} onChange={practice.setBeats} />
        <Choice legend="Divide each beat into" options={SUBDIVISIONS} value={metronome.subdivision} onChange={practice.setSubdivision} />
        {metronome.subdivision === 2 ? <Range label="Swing" unit="%" min={50} max={75} value={metronome.swing} onChange={practice.setSwing} /> : null}
      </div>
      <div className="practice-drills">
        <Trainer trainer={metronome.trainer} tempo={tempo} />
        <Silent silentBars={metronome.silentBars} />
        <Timer seconds={metronome.timerSeconds} />
      </div>
    </div>
  );
}

/** Bar and time since the start, and a silent bar when it is one. They change once a bar and once a second, and nothing else on the page changes with them. */
function Readout(): ReactNode {
  const bar = usePracticeBeat((b) => b.bar);
  const elapsed = usePracticeBeat((b) => b.elapsedSeconds);
  const silent = usePracticeBeat((b) => b.metronome.silent);
  const running = usePractice((s) => s.metronome.running);
  const timer = usePractice((s) => s.metronome.timerSeconds);
  return (
    <p className="practice-readout" data-part="readout" data-live="">
      <span className="practice-readout-bar">{running || bar > 0 ? `Bar ${String(Math.max(1, bar))}` : "Ready"}</span>
      <span className="practice-readout-time">{`${clockWords(elapsed)}${timer === null ? "" : ` of ${clockWords(timer)}`}`}</span>
      {running && silent ? <span className="practice-readout-silent">Silent bar</span> : null}
    </p>
  );
}

function Trainer({ trainer, tempo }: { readonly trainer: SpeedTrainer | null; readonly tempo: number }): ReactNode {
  const { practice } = useCommands();
  const running = usePractice((s) => s.metronome.running);
  return (
    <div className="practice-block">
      <Heading level={2} size={24}>
        Speed trainer
      </Heading>
      <Checkbox
        label="Speed up by itself"
        checked={trainer !== null}
        onChange={(on) => practice.setTrainer(on ? { step: 5, everyBars: 4, target: Math.min(400, tempo + 30) } : null)}
      />
      {trainer === null ? null : (
        <>
          <Stepper label="Add" value={trainer.step} min={1} max={20} format={bpm} onChange={(step) => practice.setTrainer({ ...trainer, step })} />
          <Stepper label="Every" value={trainer.everyBars} min={1} max={16} format={bars} onChange={(everyBars) => practice.setTrainer({ ...trainer, everyBars })} />
          <Stepper label="Up to" value={trainer.target} min={20} max={400} format={bpm} onChange={(target) => practice.setTrainer({ ...trainer, target })} />
          {running ? <TrainerNow /> : null}
        </>
      )}
    </div>
  );
}

/** Where the trainer is, as a sentence that changes once a bar. */
function TrainerNow(): ReactNode {
  const now = usePracticeBeat(({ metronome: m }) =>
    m.trainer === null ? "" : m.bpm >= m.trainer.target ? `At ${bpm(m.bpm)}, the target.` : `Now ${bpm(m.bpm)}. Next step in bar ${String(m.trainer.nextChangeBar)}.`,
  );
  return now === "" ? null : <p className="practice-trainer-now">{now}</p>;
}

function Silent({ silentBars }: { readonly silentBars: SilentBars | null }): ReactNode {
  const { practice } = useCommands();
  return (
    <div className="practice-block">
      <Heading level={2} size={24}>
        Silent bars
      </Heading>
      <Checkbox label="Go silent for some bars" checked={silentBars !== null} onChange={(on) => practice.setSilentBars(on ? { play: 3, mute: 1 } : null)} />
      {silentBars === null ? null : (
        <>
          <Stepper label="Play" value={silentBars.play} min={1} max={16} format={bars} onChange={(play) => practice.setSilentBars({ ...silentBars, play })} />
          <Stepper label="Silent" value={silentBars.mute} min={1} max={16} format={bars} onChange={(mute) => practice.setSilentBars({ ...silentBars, mute })} />
        </>
      )}
    </div>
  );
}

function Timer({ seconds }: { readonly seconds: number | null }): ReactNode {
  const { practice } = useCommands();
  const lengths = seconds === null || (TIMERS as readonly number[]).includes(seconds) ? TIMERS : [...TIMERS, seconds].sort((a, b) => a - b);
  return (
    <div className="practice-block practice-timer">
      <Heading level={2} size={24}>
        Timer
      </Heading>
      <Choice
        legend="Stop after"
        options={lengths.map((s) => ({ value: s, label: s === 0 ? "No timer" : s % 60 === 0 ? minutesWords(s / 60) : clockWords(s) }))}
        value={seconds ?? 0}
        onChange={(s) => practice.setTimer(s === 0 ? null : s)}
      />
    </div>
  );
}
