import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { Button, Go, Range } from "../../design";
import { useCommands, usePractice, usePracticeBeat, useShell } from "../../session";
import type { Tool } from "./PracticeScreen";
import { useSay } from "./Status";

/**
 * The tempo and the start button, in view whichever tool is open: the tempo in
 * the largest type of the screen, the steps and the tap, and Start.
 */
export function TempoPanel({ tool }: { readonly tool: Tool }): ReactNode {
  const tempo = usePractice((s) => s.tempo);
  const running = usePractice((s) => s.playing !== null);
  // What cannot be made cannot be started; the reason is in the tool, and Start keeps the focus.
  const held = usePractice((s) =>
    tool === "exercises"
      ? s.exercise.error !== null
      : tool === "strumming" && (s.strumming.grid.slots.length === 0 || (s.strumming.what === "progression" && (s.strumming.progression === null || s.strumming.progression.error !== null))),
  );
  const wanted = usePractice((s) => s.startFocus);
  const { practice } = useCommands();
  // The shell puts the focus on the heading of a screen it has moved to; Start takes it from there, once the shell has.
  const arrived = useShell((s) => s.screen === "practice");
  const start = useRef<HTMLButtonElement>(null);
  // Explore sent an exercise: Start is where the focus goes, so that one press plays it.
  useEffect(() => {
    if (!wanted || !arrived) return;
    start.current?.focus();
    practice.startFocused();
  }, [wanted, arrived, practice]);
  const side = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLElement>(null);
  const windowHeight = useShell((s) => s.window.height);
  useKeptInView(side, block, windowHeight);
  useTempoSaid(tempo, running);
  const slower = tempo <= 20;
  const faster = tempo >= 400;
  return (
    <div ref={side} className="practice-side">
      <section ref={block} className="practice-tempo-block" aria-label="Tempo and start">
        <Tempo tempo={tempo} running={running} />
        <div className="practice-tempo-buttons">
          <Button
            aria-label={"\u22121 bpm, slower"}
            aria-disabled={slower ? true : undefined}
            onClick={() => {
              if (!slower) practice.setTempo(tempo - 1);
            }}
          >
            {"\u22121"}
          </Button>
          <Button
            aria-label="+1 bpm, faster"
            aria-disabled={faster ? true : undefined}
            onClick={() => {
              if (!faster) practice.setTempo(tempo + 1);
            }}
          >
            +1
          </Button>
          <Button onClick={(e) => practice.tap(e.timeStamp)}>Tap tempo</Button>
        </div>
        <Go
          ref={start}
          large
          glyph={running ? "stop" : "play"}
          aria-disabled={held && !running ? true : undefined}
          onClick={() => {
            if (running) practice.stop();
            else if (!held) practice.start(tool);
          }}
        >
          {running ? "Stop" : STARTS[tool]}
        </Go>
      </section>
      <div className="practice-tempo-range">
        <Range label="Tempo" unit="bpm" min={20} max={400} value={tempo} onChange={practice.setTempo} />
      </div>
    </div>
  );
}

/** What Start starts, in the words of the tool that is open. The log has nothing of its own to play, so it clicks. */
const STARTS: Readonly<Record<Tool, string>> = {
  exercises: "Start the exercise",
  strumming: "Start strumming",
  metronome: "Start the click",
  log: "Start the click",
};

/** The number. While the speed trainer runs it is the tempo in force, and it changes when the trainer does. */
function Tempo({ tempo, running }: { readonly tempo: number; readonly running: boolean }): ReactNode {
  const inForce = usePracticeBeat((b) => b.tempo);
  return (
    <p className="practice-tempo-line">
      <span className="practice-tempo" data-part="tempo" data-live="">
        {String(Math.round(running ? inForce : tempo))}
      </span>
      <span className="practice-bpm">bpm</span>
    </p>
  );
}

/** A tempo changed while nothing sounds is said once; while something does the player hears it, and a reader would only talk over the clicks. */
function useTempoSaid(tempo: number, running: boolean): void {
  const say = useSay();
  const was = useRef(tempo);
  useEffect(() => {
    if (was.current !== tempo && !running) say(`Tempo ${String(tempo)} bpm`);
    was.current = tempo;
  }, [tempo, running, say]);
}

/** A bar that is a third of the window or less stays at the top, and a column that is nine tenths of it or less stays beside the tool; taller than that it would hide what is under it, so it scrolls like the rest. */
const BAR_SHARE = 0.3;
const COLUMN_SHARE = 0.9;

/**
 * Decides whether the tempo stays in view, and keeps what is focused clear of
 * it: it marks the column `data-kept` and lets the page scroll a focused
 * control to below the bar. One column is a bar (the column itself has no
 * box); two are a column beside the tool.
 */
function useKeptInView(side: RefObject<HTMLElement | null>, block: RefObject<HTMLElement | null>, windowHeight: number): void {
  useLayoutEffect(() => {
    const column = side.current;
    const bar = block.current;
    if (column === null || bar === null) return undefined;
    const page = document.documentElement;
    const measure = (): void => {
      const asBar = getComputedStyle(column).display === "contents";
      const held = asBar ? bar : column;
      const fits = held.offsetHeight <= (asBar ? BAR_SHARE : COLUMN_SHARE) * windowHeight;
      column.dataset.kept = fits ? "yes" : "no";
      page.style.scrollPaddingTop = asBar && fits ? `${String(held.offsetHeight)}px` : "";
    };
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(column);
    watcher.observe(bar);
    return () => {
      watcher.disconnect();
      page.style.scrollPaddingTop = "";
    };
  }, [side, block, windowHeight]);
}
