import { useEffect, useState, type ReactNode } from "react";
import { Button, Range } from "../../design";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { LOCKED_AFTER_MS, soundLocked } from "./words";

/**
 * The tempo and the start button, in view whichever tool is open: the tempo in
 * the largest type of the screen, the steps and the tap, and Start.
 */
export function TempoPanel(): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const running = usePractice((s) => s.metronome.running);
  const { practice } = useCommands();
  const slower = tempo <= 20;
  const faster = tempo >= 400;
  return (
    <div className="practice-side">
      <section className="practice-tempo-block" aria-label="Tempo and start">
        <Tempo tempo={tempo} running={running} />
        <div className="practice-tempo-buttons">
          <Button
            aria-label="Slower by 1"
            aria-disabled={slower ? true : undefined}
            onClick={() => {
              if (!slower) practice.setTempo(tempo - 1);
            }}
          >
            {"\u22121"}
          </Button>
          <Button
            aria-label="Faster by 1"
            aria-disabled={faster ? true : undefined}
            onClick={() => {
              if (!faster) practice.setTempo(tempo + 1);
            }}
          >
            +1
          </Button>
          <Button onClick={(e) => practice.tap(e.timeStamp)}>Tap tempo</Button>
        </div>
        <Button kind="solid" large onClick={() => (running ? practice.stop() : practice.start())}>
          {running ? "Stop" : "Start"}
        </Button>
        {running ? <Locked /> : null}
      </section>
      <div className="practice-tempo-range">
        <Range label="Tempo" unit="bpm" min={20} max={400} value={tempo} onChange={practice.setTempo} />
      </div>
    </div>
  );
}

/** The number. While the speed trainer runs it is the tempo in force, and it changes when the trainer does. */
function Tempo({ tempo, running }: { readonly tempo: number; readonly running: boolean }): ReactNode {
  const inForce = usePracticeBeat((b) => b.metronome.bpm);
  return (
    <p className="practice-tempo-line">
      <span className="practice-tempo" data-part="tempo" data-live="">
        {String(Math.round(running ? inForce : tempo))}
      </span>
      <span className="practice-bpm">bpm</span>
    </p>
  );
}

/** Said once, when a started metronome has not clicked yet: the browser may be holding sound back. */
function Locked(): ReactNode {
  const click = usePracticeBeat((b) => b.click);
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(LOCKED_AFTER_MS), LOCKED_AFTER_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!soundLocked(true, click, waited)) return null;
  return (
    <p role="status" className="op-field-error">
      No sound yet. Press Stop, then Start again. On a phone, check that the silent switch is off.
    </p>
  );
}
