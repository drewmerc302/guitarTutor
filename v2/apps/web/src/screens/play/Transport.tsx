import type { ClockMode, CountInBars } from "@gt/contracts";
import type { ReactNode, RefObject } from "react";
import { Button, Choice, Stepper } from "../../design";
import { useCommands, usePlay } from "../../session";

const COUNT_IN: readonly { value: CountInBars; label: string }[] = [
  { value: 0, label: "Off" },
  { value: 1, label: "1 bar" },
  { value: 2, label: "2 bars" },
];
const CLOCK: readonly { value: ClockMode; label: string }[] = [
  { value: "metric", label: "Time" },
  { value: "step", label: "Step" },
];

export interface TransportProps {
  /** Takes the focus when a loop is cleared while one of its ends has it. */
  loopButton: RefObject<HTMLButtonElement | null>;
  /** Stage: leaves it. */
  onLeaveStage?: (() => void) | undefined;
}

/** Disabled the way a stepper's limit is: it keeps the focus and does nothing. */
const inert = (off: boolean, act: () => void): { "aria-disabled": true | undefined; onClick: () => void } => ({
  "aria-disabled": off ? true : undefined,
  onClick: () => {
    if (!off) act();
  },
});

/**
 * Everything that moves the piece: play or pause, back, speed, count-in, loop,
 * Time or Step and the bar. In Step there is no clock to set, so the controls
 * of the clock give way to two large buttons to step with.
 */
export function Transport({ loopButton, onLeaveStage }: TransportProps): ReactNode {
  const t = usePlay((s) => s.transport);
  const { play } = useCommands();
  if (t === null) return null;
  const stepping = t.clockMode === "step";
  const timed = t.enabled["clock-metric"];
  const looped = t.loop !== null;

  const bar = <Stepper label="Bar" value={t.bar} min={1} max={Math.max(1, t.barCount)} format={(v) => `${String(v)} of ${String(Math.max(1, t.barCount))}`} onChange={play.seekBar} />;
  const clock = timed ? (
    <Choice<ClockMode> legend="Play by" options={CLOCK} value={t.clockMode} onChange={(mode) => void play.setClockMode(mode)} />
  ) : (
    <p className="play-reason">The timing in this file is unclear, so it plays one note at a time.</p>
  );
  const back = (
    <Button large onClick={play.backToStart}>
      {looped ? "Back to loop start" : "Back to start"}
    </Button>
  );

  return (
    <div className="play-transport" role="group" aria-label="Transport" data-mode={stepping ? "step" : "time"}>
      {stepping ? (
        <>
          <Button large {...inert(!t.enabled["step-back"], play.stepBack)}>
            Back one note
          </Button>
          <Button kind="solid" large {...inert(!t.enabled["step-forward"], play.stepForward)}>
            Next note
          </Button>
          {back}
        </>
      ) : (
        <>
          <Button kind="solid" large onClick={t.playing ? play.pause : play.play}>
            {t.playing ? "Pause" : "Play"}
          </Button>
          {back}
          <div className="play-speed">
            <Stepper label="Speed" value={Math.round(t.speed * 100)} min={25} max={100} step={5} format={(v) => `${String(v)}%`} onChange={(v) => play.setSpeed(v / 100)} />
            <p className="play-tempo">{`${String(Math.round(t.tempo))} bpm`}</p>
          </div>
          <Choice<CountInBars> legend="Count-in" options={COUNT_IN} value={t.countIn} onChange={play.setCountIn} />
        </>
      )}
      <Button ref={loopButton} onClick={looped ? play.clearLoop : play.loopCurrentBar}>
        {looped ? "Clear loop" : "Loop this bar"}
      </Button>
      {clock}
      {bar}
      {onLeaveStage === undefined ? null : <Button onClick={onLeaveStage}>Leave Stage</Button>}
    </div>
  );
}
