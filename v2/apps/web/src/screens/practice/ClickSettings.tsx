import type { Subdivision } from "@gt/contracts";
import type { ReactNode } from "react";
import { Choice, Heading, Range, Stepper, Toggle } from "../../design";
import { useCommands, usePractice } from "../../session";
import { AccentGrid } from "./AccentGrid";
import { SUBDIVISION_LABELS, clockWords, minutesWords } from "./words";

const SUBDIVISIONS: readonly { value: Subdivision; label: string }[] = ([1, 2, 3, 4, 5, 6, 8] as const).map((value) => ({ value, label: SUBDIVISION_LABELS[value] }));

/** The timer's usual lengths, in seconds; 0 is none. */
const TIMERS = [0, 300, 600, 1200, 1800] as const;

const bars = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;

/**
 * What a click is made of (UX-04a rule 3): beats in a bar, which of them are loud, how each beat is divided, swing,
 * silent bars, and when it stops by itself. The speed trainer is the transport's. Beside the rail the accent grid is on
 * the stage, where it has the room to be read while it plays (`grid` false).
 */
export function ClickSettings({ grid = true }: { readonly grid?: boolean }): ReactNode {
  const metronome = usePractice((s) => s.metronome);
  const { practice } = useCommands();
  const { silentBars, timerSeconds } = metronome;
  const lengths = timerSeconds === null || (TIMERS as readonly number[]).includes(timerSeconds) ? TIMERS : [...TIMERS, timerSeconds].sort((a, b) => a - b);
  return (
    <div className="practice-form practice-click-settings" data-part="click-settings">
      <Stepper label="Beats in a bar" value={metronome.beatsPerBar} min={1} max={16} onChange={practice.setBeats} />
      {grid ? <AccentGrid /> : null}
      <Choice legend="Divide each beat into" options={SUBDIVISIONS} value={metronome.subdivision} onChange={practice.setSubdivision} />
      {metronome.subdivision === 2 ? <Range label="Swing" unit="%" min={50} max={75} value={metronome.swing} onChange={practice.setSwing} /> : null}
      <div className="practice-block">
        <Heading level={3} size={24}>
          Silent bars
        </Heading>
        <Toggle label="Go silent for some bars" checked={silentBars !== null} onChange={(on) => practice.setSilentBars(on ? { play: 3, mute: 1 } : null)} />
        {silentBars === null ? null : (
          <>
            <Stepper label="Play" value={silentBars.play} min={1} max={16} format={bars} onChange={(play) => practice.setSilentBars({ ...silentBars, play })} />
            <Stepper label="Silent" value={silentBars.mute} min={1} max={16} format={bars} onChange={(mute) => practice.setSilentBars({ ...silentBars, mute })} />
          </>
        )}
      </div>
      <div className="practice-block practice-timer">
        <Choice
          legend="Stop after"
          options={lengths.map((s) => ({ value: s, label: s === 0 ? "Never" : s % 60 === 0 ? minutesWords(s / 60) : clockWords(s) }))}
          value={timerSeconds ?? 0}
          onChange={(s) => practice.setTimer(s === 0 ? null : s)}
        />
      </div>
    </div>
  );
}
