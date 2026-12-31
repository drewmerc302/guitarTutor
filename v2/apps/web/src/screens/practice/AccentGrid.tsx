import type { ClickLevel } from "@gt/contracts";
import { memo, useCallback, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { clickName } from "./words";

interface ClickProps {
  index: number;
  subdivision: number;
  level: ClickLevel;
  /** The click sounding now. It is the one place this grid changes on a beat. */
  current: boolean;
  /** The one click that Tab arrives on. */
  stop: boolean;
  cycle(index: number): void;
  onKey(e: KeyboardEvent<HTMLButtonElement>, index: number): void;
  focused(index: number): void;
}

/**
 * One click of the bar, a button: its height says how loud it is, and a tap
 * moves it to the next level. Primitive props only, so that a beat draws two
 * of them again and not all.
 */
const Click = memo(function Click({ index, subdivision, level, current, stop, cycle, onKey, focused }: ClickProps): ReactNode {
  const within = index % subdivision;
  return (
    <button
      type="button"
      className="practice-click"
      data-index={index}
      data-level={level}
      data-current={current ? "" : undefined}
      aria-current={current ? "true" : undefined}
      aria-label={clickName(index, subdivision, level)}
      tabIndex={stop ? 0 : -1}
      onClick={() => cycle(index)}
      onKeyDown={(e) => onKey(e, index)}
      onFocus={() => focused(index)}
    >
      <span className="practice-click-level" aria-hidden="true" />
      <span className="practice-click-count" aria-hidden="true">
        {within === 0 ? String(Math.floor(index / subdivision) + 1) : "\u00b7"}
      </span>
    </button>
  );
});

/**
 * The accent grid: every click of a bar, grouped by beat, one place to arrive
 * by Tab and the arrow keys, Home and End to go along it. The click sounding
 * now is printed in reverse, with a heavy rule under it, on the beat and
 * without movement.
 */
export function AccentGrid(): ReactNode {
  const levels = usePractice((s) => s.metronome.levels);
  const subdivision = usePractice((s) => s.metronome.subdivision);
  const drumsAlone = usePractice((s) => s.metronome.drums.beat !== null && !s.metronome.drums.click);
  const click = usePracticeBeat((b) => b.click);
  const { practice } = useCommands();
  const hint = useId();
  const grid = useRef<HTMLDivElement>(null);
  /** The click that Tab arrives on: the last one that had the focus. */
  const [arrival, setArrival] = useState(0);
  const last = levels.length - 1;
  const stop = Math.min(arrival, Math.max(last, 0));
  const beats = Math.max(1, Math.round(levels.length / subdivision));

  const onKey = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, index: number): void => {
      const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? Math.min(index + 1, last) : e.key === "ArrowLeft" || e.key === "ArrowUp" ? Math.max(index - 1, 0) : e.key === "Home" ? 0 : e.key === "End" ? last : null;
      if (to === null || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      grid.current?.querySelector<HTMLElement>(`[data-index="${String(to)}"]`)?.focus();
    },
    [last],
  );

  return (
    <div className="practice-accents-group">
      <div ref={grid} className="practice-accents" data-part="accent-grid" data-live="" role="group" aria-label="Loudness of each click" aria-describedby={hint} style={{ "--practice-clicks": subdivision } as CSSProperties}>
        {Array.from({ length: beats }, (_, beat) => (
          <div key={beat} className="practice-beat">
            {levels.slice(beat * subdivision, (beat + 1) * subdivision).map((level, within) => {
              const index = beat * subdivision + within;
              return (
                <Click key={index} index={index} subdivision={subdivision} level={level} current={click === index} stop={index === stop} cycle={practice.cycleAccent} onKey={onKey} focused={setArrival} />
              );
            })}
          </div>
        ))}
      </div>
      <p id={hint} className="practice-hint">
        {drumsAlone ? "The drums play without the click. The boxes show the beat." : "Press a click to make it louder or softer: loud, normal, soft, silent."}
      </p>
    </div>
  );
}
