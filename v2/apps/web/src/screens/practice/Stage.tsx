import type { StrumGridVM } from "@gt/contracts";
import { useMemo, useState, type ReactNode } from "react";
import { Button, LinkButton } from "../../design";
import { ChordDiagram, StrumGrid } from "../../parts";
import { useCommands, usePractice, usePracticeBeat } from "../../session";
import { AccentGrid } from "./AccentGrid";
import { ExerciseNeck } from "./ExerciseNeck";
import { ChordNow, Chords } from "./Progression";
import { clockWords } from "./words";
import { useShort, useWidth } from "./useWidth";

/** What the drill looks like while it is practiced: a neck and its tab, the strumming pattern, or the click (with its accent grid beside the rail, `accents`). */
export function Stage({ accents = false }: { readonly accents?: boolean }): ReactNode {
  const kind = usePractice((s) => s.drill.kind);
  return (
    <div className="practice-stage" data-part="stage" data-kind={kind}>
      {kind === "scale" ? <ScaleStage /> : kind === "keys" ? <KeysStage /> : kind === "strumming" ? <StrumStage /> : <ClickStage accents={accents} />}
    </div>
  );
}

/** Why the drill cannot start, in words, with the way out. */
function Problem({ kind }: { readonly kind: "scale" | "keys" }): ReactNode {
  const problem = usePractice((s) => s.drill.problem);
  const straight = usePractice((s) => s.exercise.choice.pattern === "straight");
  const { practice } = useCommands();
  if (problem === null) return null;
  return (
    <div className="practice-problem" data-part="exercise-error" role="alert">
      <p className="op-field-error">{problem}</p>
      <div className="practice-problem-actions">
        {kind === "scale" && !straight ? <Button onClick={() => practice.setExercise({ pattern: "straight" })}>Use straight notes</Button> : null}
        {kind === "scale" ? <LinkButton onClick={() => void practice.showInExplore()}>Back to Explore</LinkButton> : null}
      </div>
    </div>
  );
}

function ScaleStage(): ReactNode {
  const problem = usePractice((s) => s.drill.problem);
  return (
    <>
      <Problem kind="scale" />
      {problem === null ? <ExerciseNeck /> : null}
    </>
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
      <Problem kind="keys" />
      {problem === null ? <ExerciseNeck /> : null}
    </>
  );
}

/** The pattern with the slot that sounds, and the chord or the chords of the progression. */
function StrumStage(): ReactNode {
  const { grid, chordName, chord, progression } = usePractice((s) => s.strumming);
  const problem = usePractice((s) => s.drill.problem);
  const [host, width] = useWidth<HTMLDivElement>();
  const [looked, setLooked] = useState(0);
  const picked = progression === null ? 0 : Math.min(looked, Math.max(0, progression.chords.length - 1));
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
      <div className="practice-strum-side">
        {progression === null ? (
          chord === null ? (
            <p>{`${chordName} cannot be played in this tuning.`}</p>
          ) : (
            <ChordDiagram vm={chord} size="large" mode="play" />
          )
        ) : (
          <>
            <Chords progression={progression} picked={picked} onPick={setLooked} />
            <ChordNow progression={progression} picked={picked} />
          </>
        )}
      </div>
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
function ClickStage({ accents }: { readonly accents: boolean }): ReactNode {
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
      {accents ? <AccentGrid /> : null}
    </>
  );
}
