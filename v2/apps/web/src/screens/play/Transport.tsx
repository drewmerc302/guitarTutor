import type { ClockMode, CountInBars } from "@gt/contracts";
import { useRef, type ReactNode, type RefObject } from "react";
import { Button, Choice, Stepper } from "../../design";
import { useCommands, usePlay } from "../../session";
import { useTell } from "./Announce";
import { useDock } from "./measure";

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
}

/** Disabled the way a stepper's limit is: it keeps the focus and does nothing. */
const inertWhen = (off: boolean, act: () => void): { "aria-disabled": true | undefined; onClick: () => void } => ({
  "aria-disabled": off ? true : undefined,
  onClick: () => {
    if (!off) act();
  },
});

/**
 * Everything that moves the piece: play or pause, back, speed, loop, Stage and,
 * while it is paused, count-in, Time or Step and the bar. A hand that is
 * playing reaches six buttons; the rest keeps its place but is out of sight, out
 * of the tab order and out of the reading order until the piece stops. In Step
 * there is no clock to set, so the controls of the clock give way to two large
 * buttons to step with.
 */
export function Transport({ loopButton }: TransportProps): ReactNode {
  const t = usePlay((s) => s.transport);
  const stage = usePlay((s) => s.stage);
  const { play } = useCommands();
  const tell = useTell();
  const bar = useRef<HTMLDivElement>(null);
  useDock(bar, t !== null);
  if (t === null) return null;
  const stepping = t.clockMode === "step";
  const timed = t.enabled["clock-metric"];
  const looped = t.loop !== null;
  const last = Math.max(1, t.barCount);

  const stepper = <Stepper label="Bar" quiet value={t.bar} min={1} max={last} format={(v) => `${String(v)} of ${String(last)}`} onChange={play.seekBar} />;
  const clock = timed ? (
    <Choice<ClockMode>
      legend="Play by"
      options={CLOCK}
      value={t.clockMode}
      onChange={(mode) => {
        if (!play.setClockMode(mode).ok) tell();
      }}
    />
  ) : (
    <p className="play-reason">The timing in this file is unclear, so it plays one note at a time.</p>
  );
  const back = (
    <Button large onClick={play.backToStart}>
      {looped ? "Back to loop start" : "Back to start"}
    </Button>
  );
  const loop = (
    <Button large ref={loopButton} aria-label={looped ? "Clear loop" : "Loop this bar"} onClick={looped ? play.clearLoop : play.loopCurrentBar}>
      {looped ? "Clear loop" : "Loop"}
    </Button>
  );
  const toggle = (
    <Button large data-part="stage-toggle" onClick={play.toggleStage}>
      {stage ? "Leave Stage" : "Stage"}
    </Button>
  );

  return (
    <div ref={bar} className="play-transport" role="group" aria-label="Transport" data-mode={stepping ? "step" : "time"}>
      {stepping ? (
        <>
          <Button large {...inertWhen(!t.enabled["step-back"], play.stepBack)}>
            Back one note
          </Button>
          <Button kind="solid" large {...inertWhen(!t.enabled["step-forward"], play.stepForward)}>
            Next note
          </Button>
          {back}
          {loop}
          {stage ? null : (
            <div className="play-away">
              {clock}
              {stepper}
            </div>
          )}
        </>
      ) : (
        <>
          <Button kind="solid" large data-part="play" onClick={t.playing ? play.pause : play.play}>
            {t.playing ? "Pause" : "Play"}
          </Button>
          {back}
          <div className="play-speed">
            <Stepper label="Speed" value={Math.round(t.speed * 100)} min={25} max={100} step={5} format={(v) => `${String(v)}%`} onChange={(v) => play.setSpeed(v / 100)} />
          </div>
          {loop}
          {stage ? null : (
            <div className="play-away" inert={t.playing}>
              <Choice<CountInBars> legend="Count-in" options={COUNT_IN} value={t.countIn} onChange={play.setCountIn} />
              {clock}
              {stepper}
            </div>
          )}
        </>
      )}
      {toggle}
    </div>
  );
}
