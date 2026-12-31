import type { Subdivision } from "@gt/contracts";
import type { ReactNode } from "react";
import { Choice, Heading, Range, Stepper, Toggle } from "../../design";
import { CLICK_SOUNDS, useClickSound, useCommands, usePractice } from "../../session";
import { SpeedSettings } from "./Transport";
import { SUBDIVISION_LABELS, clockWords, minutesWords } from "./words";

const SUBDIVISIONS: readonly { value: Subdivision; label: string }[] = ([1, 2, 3, 4, 5, 6, 8] as const).map((value) => ({ value, label: SUBDIVISION_LABELS[value] }));

/** The timer's usual lengths, in seconds; 0 is none. */
const TIMERS = [0, 300, 600, 1200, 1800] as const;

const bars = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;

function Card({ name, children }: { readonly name: string; readonly children: ReactNode }): ReactNode {
  return (
    <section className="practice-setting">
      <Heading level={3} size={24}>
        {name}
      </Heading>
      {children}
    </section>
  );
}

/**
 * What a click is made of (UX-04a rule 3), a card for each, all in sight under the click itself: beats in a bar and how
 * each is divided, a drum beat with it or in its place, speeding up, silent bars, and when it stops by itself.
 */
export function ClickSettings(): ReactNode {
  const metronome = usePractice((s) => s.metronome);
  const { practice } = useCommands();
  const { drums, silentBars, timerSeconds } = metronome;
  const lengths = timerSeconds === null || (TIMERS as readonly number[]).includes(timerSeconds) ? TIMERS : [...TIMERS, timerSeconds].sort((a, b) => a - b);
  return (
    <div className="practice-settings" data-part="click-settings">
      <Card name="Beats">
        <Stepper label="Beats in a bar" value={metronome.beatsPerBar} min={1} max={16} onChange={practice.setBeats} />
        <Choice legend="Divide each beat into" chips all options={SUBDIVISIONS} value={metronome.subdivision} onChange={practice.setSubdivision} />
        {metronome.subdivision === 2 ? <Range label="Swing" unit="%" min={50} max={75} value={metronome.swing} onChange={practice.setSwing} /> : null}
        <Choice legend="Sound" chips all options={CLICK_SOUNDS} value={useClickSound()} onChange={practice.setClickSound} />
      </Card>
      <Card name="Drums">
        {drums.beats.length === 0 ? (
          <p className="practice-hint">Drums play with 3, 4 or 6 beats in a bar.</p>
        ) : (
          <>
            <Toggle label="Drums only - no click" checked={drums.beat !== null && !drums.click} onChange={(on) => practice.setDrumClick(!on)} />
            <Choice legend="Beat" chips all options={[{ value: "", label: "No drums" }, ...drums.beats]} value={drums.beat ?? ""} onChange={(beat) => practice.setDrumBeat(beat === "" ? null : beat)} />
          </>
        )}
      </Card>
      <Card name="Get faster">
        <SpeedSettings />
      </Card>
      <Card name="Silent bars">
        <Toggle label="Go silent for some bars" checked={silentBars !== null} onChange={(on) => practice.setSilentBars(on ? { play: 3, mute: 1 } : null)} />
        {silentBars === null ? (
          <p className="practice-hint">The metronome drops out and comes back, to test your own time.</p>
        ) : (
          <div className="practice-setting-pair">
            <Stepper label="Play" value={silentBars.play} min={1} max={16} format={bars} onChange={(play) => practice.setSilentBars({ ...silentBars, play })} />
            <Stepper label="Silent" value={silentBars.mute} min={1} max={16} format={bars} onChange={(mute) => practice.setSilentBars({ ...silentBars, mute })} />
          </div>
        )}
      </Card>
      <Card name="Timer">
        <Choice
          legend="Stop after"
          chips
          options={lengths.map((s) => ({ value: s, label: s === 0 ? "Never" : s % 60 === 0 ? minutesWords(s / 60) : clockWords(s) }))}
          value={timerSeconds ?? 0}
          onChange={(s) => practice.setTimer(s === 0 ? null : s)}
        />
      </Card>
    </div>
  );
}
