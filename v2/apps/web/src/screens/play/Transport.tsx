import type { ClockMode, CountInBars } from "@gt/contracts";
import { useEffect, useRef, type CSSProperties, type ReactNode, type RefObject } from "react";
import { Button, Choice, Go, Stepper, Toggle } from "../../design";
import { createPortal } from "react-dom";
import { useCommands, usePlay, useShell } from "../../session";
import { useTell } from "./Announce";
import { BendGauge } from "./BendGauge";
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
  loopButton: RefObject<HTMLInputElement | null>;
  /** On a phone: where what goes away while it plays (count-in, Time or Step, the bar) and the bend gauge stand, under the window. */
  more?: HTMLElement | null;
  /** Put away, over the neck of a phone on its side: out of sight and out of the tab order. */
  away?: boolean;
  /** On a phone on its side, while the tab is out of sight: asks for it. */
  onShowTab?: () => void;
  showTab?: RefObject<HTMLButtonElement | null>;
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
export function Transport({ loopButton, more = null, away = false, onShowTab, showTab }: TransportProps): ReactNode {
  const t = usePlay((s) => s.transport);
  const stage = usePlay((s) => s.stage);
  const { play } = useCommands();
  const tell = useTell();
  const bar = useRef<HTMLDivElement>(null);
  // On a phone held upright the transport is one block of what a hand reaches; the rest stands under it.
  const upright = more !== null;
  const windowHeight = useShell((s) => s.window.height);
  useDock(bar, t !== null, windowHeight, upright);
  // The arrow keys change the speed and the shell says so; the output of the speed is for its own buttons, so it is told to keep quiet while a key is down.
  useEffect(() => {
    let timer: number | undefined;
    const quiet = (e: KeyboardEvent): void => {
      if ((e.key !== "ArrowUp" && e.key !== "ArrowDown") || e.ctrlKey || e.metaKey || e.altKey) return;
      const out = bar.current?.querySelector(".play-speed output");
      if (out === null || out === undefined || (e.target instanceof Element && out.parentElement?.contains(e.target) === true)) return;
      out.setAttribute("aria-live", "off");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => out.removeAttribute("aria-live"), 300);
    };
    document.addEventListener("keydown", quiet, true);
    return () => {
      document.removeEventListener("keydown", quiet, true);
      window.clearTimeout(timer);
    };
  }, []);
  if (t === null) return null;
  const stepping = t.clockMode === "step";
  const timed = t.enabled["clock-metric"];
  const looped = t.loop !== null;
  const last = Math.max(1, t.barCount);

  const stepper = (
    <div key="bar" className="play-bar" style={{ "--bar-chars": String(`${String(last)} of ${String(last)}`.length) } as CSSProperties}>
      <Stepper label="Bar" quiet value={t.bar} min={1} max={last} format={(v) => `${String(v)} of ${String(last)}`} onChange={play.seekBar} />
    </div>
  );
  const clock = timed ? (
    <Choice<ClockMode>
      key="clock"
      legend="Play by"
      options={CLOCK}
      value={t.clockMode}
      onChange={(mode) => {
        if (!play.setClockMode(mode).ok) tell();
      }}
    />
  ) : (
    <p key="clock" className="play-reason">
      The timing in this file is unclear, so it plays one note at a time.
    </p>
  );
  const back = (
    <Button key="back" large onClick={play.backToStart}>
      {looped ? "Back to loop start" : "Back to start"}
    </Button>
  );
  // On or off, and which bars it holds: a toggle that says its state in words.
  const loopState = t.loop === null ? "off" : t.loop.fromBar === t.loop.toBar ? `bar ${String(t.loop.fromBar)}` : `bars ${String(t.loop.fromBar)} to ${String(t.loop.toBar)}`;
  const loop = (
    <div key="loop" className="play-loop">
      <Toggle ref={loopButton} label="Loop" state={loopState} checked={looped} onChange={(on) => (on ? play.loopCurrentBar() : play.clearLoop())} />
    </div>
  );
  const toggle = (
    <Button key="toggle" large data-part="stage-toggle" onClick={play.toggleStage}>
      {stage ? "Leave stand view" : "Stand view"}
    </Button>
  );
  const tab =
    onShowTab === undefined ? null : (
      <Button key="tab" large ref={showTab} aria-label="Show the tab" onClick={onShowTab}>
        Tab
      </Button>
    );
  // What goes away while it plays keeps its place, and the bend gauges are drawn in it: there is nothing else to lay out round them.
  const middle = (
    <div key="middle" className="play-middle" data-stage={stage ? "" : undefined}>
      {stage ? null : (
        <div key="away" className="play-away" inert={!stepping && t.playing}>
          {stepping ? null : <Choice<CountInBars> key="count-in" legend="Count-in" options={COUNT_IN} value={t.countIn} onChange={play.setCountIn} />}
          {clock}
          {stepper}
        </div>
      )}
      {stage || t.playing ? <BendGauge /> : null}
    </div>
  );

  // One list with a key on every part, so that going from Time to Step keeps what both have, the focus in the choice included.
  const parts = stepping
    ? [
        <Button key="step-back" large {...inertWhen(!t.enabled["step-back"], play.stepBack)}>
          Back one note
        </Button>,
        <Go key="step-forward" large {...inertWhen(!t.enabled["step-forward"], play.stepForward)}>
          Next note
        </Go>,
        back,
        loop,
        upright ? null : middle,
        tab,
        toggle,
      ]
    : [
        <Go key="play" large glyph={t.playing ? "pause" : "play"} data-part="play" onClick={t.playing ? play.pause : play.play}>
          {t.playing ? "Pause" : "Play"}
        </Go>,
        back,
        <div key="speed" className="play-speed">
          <Stepper label="Speed" value={Math.round(t.speed * 100)} min={25} max={100} step={5} format={(v) => `${String(v)}%`} onChange={(v) => play.setSpeed(v / 100)} />
        </div>,
        loop,
        upright ? null : middle,
        tab,
        toggle,
      ];
  return (
    <>
      <div ref={bar} className="play-transport" role="group" aria-label="Transport" data-mode={stepping ? "step" : "time"} data-away={away ? "" : undefined} inert={away}>
        {parts}
      </div>
      {more === null ? null : createPortal(middle, more)}
    </>
  );
}
