import type { CSSProperties, ReactNode } from "react";
import { useReducedMotion } from "../../neck";
import { useCommands, usePractice, usePracticeBeat } from "../../session";

/**
 * The beat to look at from across the room: an arm that is at one side of its arc on every beat, and at its foot a disc
 * with the number of the beat, which lights as the beat sounds and is largest on the first of the bar. It is also a
 * large Start and Stop. Each beat draws the swing anew (the `key`), so the arm never runs away from the click, whatever
 * the tempo does. With reduced motion the arm stands still and only the number and the light change.
 */
export function Arm(): ReactNode {
  const { practice } = useCommands();
  const running = usePractice((s) => s.metronome.running);
  const beats = usePractice((s) => s.metronome.beatsPerBar);
  const subdivision = usePractice((s) => s.metronome.subdivision);
  const levels = usePractice((s) => s.metronome.levels);
  const beat = usePracticeBeat((b) => (b.click === null ? null : Math.floor(b.click / subdivision)));
  const bar = usePracticeBeat((b) => b.bar);
  const silent = usePracticeBeat((b) => b.metronome.silent);
  const bpm = usePracticeBeat((b) => b.metronome.bpm);
  const still = useReducedMotion();
  const count = running && beat !== null ? bar * beats + beat : null;
  const quiet = silent || (beat !== null && levels[beat * subdivision] === "silent");
  return (
    <button
      type="button"
      className="practice-arm"
      data-part="arm"
      data-live=""
      data-beat={count === null ? "none" : beat === 0 ? "first" : "other"}
      data-quiet={quiet ? "" : undefined}
      aria-label={running ? "Swinging arm: stop the metronome" : "Swinging arm: start the metronome"}
      style={{ "--practice-beat-s": `${String(60 / bpm)}s` } as CSSProperties}
      onClick={() => {
        if (running) practice.stop();
        else practice.start("click");
      }}
    >
      <svg viewBox="40 34 220 286" aria-hidden="true" focusable="false">
        <path className="practice-arm-arc" d="M52 96A170 170 0 0 1 248 96" />
        <g key={count ?? "rest"} data-way={count === null || still ? undefined : count % 2 === 0 ? "right" : "left"}>
          <g className="practice-arm-swing">
            <line x1="150" y1="250" x2="150" y2="80" />
            <circle className="practice-arm-bob" cx="150" cy="80" r="20" />
          </g>
          <circle className="practice-arm-foot" cx="150" cy="250" r="46" />
          {count === null || beat === null ? (
            <path className="practice-arm-go" d="M137 229L172 250L137 271Z" />
          ) : (
            <text x="150" y="250" dy="0.35em">
              {beat + 1}
            </text>
          )}
        </g>
      </svg>
    </button>
  );
}
