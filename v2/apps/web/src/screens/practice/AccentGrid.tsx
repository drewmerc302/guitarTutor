import type { ClickLevel } from "@gt/contracts";
import { memo, type ReactNode } from "react";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { clickName } from "./words";

interface ClickProps {
  index: number;
  subdivision: number;
  level: ClickLevel;
  /** The click sounding now. It is the one place this grid changes on a beat. */
  current: boolean;
  cycle(index: number): void;
}

/**
 * One click of the bar, a button: its height says how loud it is, and a tap
 * moves it to the next level. Primitive props only, so that a beat draws two
 * of them again and not all.
 */
const Click = memo(function Click({ index, subdivision, level, current, cycle }: ClickProps): ReactNode {
  const within = index % subdivision;
  return (
    <button
      type="button"
      className="practice-click"
      data-level={level}
      data-current={current ? "" : undefined}
      aria-current={current ? "true" : undefined}
      aria-label={clickName(index, subdivision, level)}
      onClick={() => cycle(index)}
    >
      <span className="practice-click-level" aria-hidden="true" />
      <span className="practice-click-count" aria-hidden="true">
        {within === 0 ? String(Math.floor(index / subdivision) + 1) : "\u00b7"}
      </span>
    </button>
  );
});

/**
 * The accent grid: every click of a bar, grouped by beat. The click sounding
 * now is printed in reverse, with a heavy rule under it, on the beat and
 * without movement.
 */
export function AccentGrid(): ReactNode {
  const levels = usePractice((s) => s.metronome.levels);
  const subdivision = usePractice((s) => s.metronome.subdivision);
  const click = usePracticeBeat((b) => b.click);
  const { practice } = useCommands();
  const beats = Math.max(1, Math.round(levels.length / subdivision));
  return (
    <div className="practice-accents" data-part="accent-grid" data-live="">
      {Array.from({ length: beats }, (_, beat) => (
        <div key={beat} className="practice-beat">
          {levels.slice(beat * subdivision, (beat + 1) * subdivision).map((level, within) => {
            const index = beat * subdivision + within;
            return <Click key={index} index={index} subdivision={subdivision} level={level} current={click === index} cycle={practice.cycleAccent} />;
          })}
        </div>
      ))}
    </div>
  );
}
