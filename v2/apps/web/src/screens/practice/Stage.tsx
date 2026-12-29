import type { StrumGridVM } from "@gt/contracts";
import { useMemo, type ReactNode } from "react";
import { StrumGrid } from "../../parts";
import { usePractice, usePracticeBeat } from "../../session";
import { AccentGrid } from "./AccentGrid";
import { ExerciseNeck } from "./ExerciseNeck";
import { KeysProblem } from "./Problem";
import { Chords, Shape } from "./Progression";
import { Song } from "./Song";
import { clockWords } from "./words";
import { useShort, useWidth } from "./useWidth";

/** What a drill without the page's neck looks like while it is practiced: the keys on a neck of their own with its tab, the strumming pattern, or the click with its accents. */
export function Stage(): ReactNode {
  const kind = usePractice((s) => s.drill.kind);
  return (
    <div className="practice-stage" data-part="stage" data-kind={kind}>
      {kind === "keys" ? <KeysStage /> : kind === "strumming" ? <StrumStage /> : <ClickStage />}
    </div>
  );
}

/** The key that sounds, large, and the one that comes next, faint (J70). On a short window it stands in the title line (the header draws it there). */
export function KeyName(): ReactNode {
  const names = usePractice((s) => s.keys.names);
  const at = usePracticeBeat((b) => b.keyIndex);
  const here = at ?? 0;
  const now = names[here];
  const next = names.length === 0 ? undefined : names[(here + 1) % names.length];
  return (
    <div className="practice-keyname" data-part="key-name" data-live="">
      <p className="practice-keyname-now" aria-label={now === undefined ? undefined : `Key ${now}`}>
        {now ?? ""}
      </p>
      {next === undefined ? null : (
        <p className="practice-keyname-next" data-part="next-key">
          <span className="practice-keyname-label">Next</span>
          {next}
        </p>
      )}
    </div>
  );
}

function KeysStage(): ReactNode {
  const problem = usePractice((s) => s.drill.problem);
  const short = useShort();
  return (
    <>
      {short ? null : <KeyName />}
      <KeysProblem />
      {problem === null ? <ExerciseNeck /> : null}
    </>
  );
}

/** The pattern with the slot that sounds, and under it the chord as large as the page allows, or the progression with its chord of now and the next. */
function StrumStage(): ReactNode {
  const { grid, chordName, chord, progression } = usePractice((s) => s.strumming);
  const problem = usePractice((s) => s.drill.problem);
  const [host, width] = useWidth<HTMLDivElement>();
  return (
    <>
      {problem === null ? null : (
        <p className="op-field-error" role="alert" data-part="pattern-error">
          {problem}
        </p>
      )}
      <div ref={host} className="practice-grid">
        {grid.slots.length > 0 ? <LiveGrid grid={grid} width={width} /> : null}
      </div>
      {progression === null ? (
        <div className="practice-one-chord">
          <p className="practice-chord-name">{chordName}</p>
          <Shape name={chordName} diagram={chord} />
        </div>
      ) : progression.song === null ? (
        <Chords progression={progression} />
      ) : (
        <Song progression={progression} song={progression.song} />
      )}
    </>
  );
}

/** The grid, with the slot that sounds. It is the one part of the strumming that moves with the clicks. */
function LiveGrid({ grid, width }: { readonly grid: StrumGridVM; readonly width: number }): ReactNode {
  const slot = usePracticeBeat((b) => b.strumSlot);
  const vm = useMemo(() => ({ ...grid, current: slot }), [grid, slot]);
  return <StrumGrid vm={vm} width={width} />;
}

/** Bar and time since the start, and a silent bar when it is one: they change once a bar and once a second. */
function ClickStage(): ReactNode {
  const bar = usePracticeBeat((b) => b.bar);
  const elapsed = usePracticeBeat((b) => b.elapsedSeconds);
  const silent = usePracticeBeat((b) => b.metronome.silent);
  const running = usePractice((s) => s.metronome.running);
  const timer = usePractice((s) => s.metronome.timerSeconds);
  return (
    <>
      <p className="practice-readout" data-part="readout" data-live="">
        <span className="practice-readout-bar">{running || bar > 0 ? `Bar ${String(Math.max(1, bar))}` : "Ready"}</span>
        <span className="practice-readout-time">{`${clockWords(elapsed)}${timer === null ? "" : ` of ${clockWords(timer)}`}`}</span>
        {running && silent ? <span className="practice-readout-silent">Silent bar</span> : null}
      </p>
      <AccentGrid />
    </>
  );
}
