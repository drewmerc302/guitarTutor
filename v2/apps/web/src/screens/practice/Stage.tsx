import type { ReactNode } from "react";
import { Swatch } from "../../neck";
import { usePractice, usePracticeBeat } from "../../session";
import { KeyBoxes } from "../explore";
import { AccentGrid } from "./AccentGrid";
import { Arm } from "./Arm";
import { ClickSettings } from "./ClickSettings";
import { ExerciseNeck } from "./ExerciseNeck";
import { KeysProblem } from "./Problem";
import { PatternGrid } from "./PatternGrid";
import { ProgressionPage } from "./ProgressionPage";
import { Song } from "./Song";
import { clockWords } from "./words";
import { useShort } from "./useWidth";

/** What a drill without the page's neck looks like while it is practiced: the keys on a neck of their own with its tab, the strumming pattern, or the click with its accents. */
export function Stage(): ReactNode {
  const kind = usePractice((s) => s.drill.kind);
  return (
    <div className="practice-stage" data-part="stage" data-kind={kind}>
      {kind === "keys" ? <KeysStage /> : kind === "strumming" ? <StrumStage /> : <ClickStage />}
    </div>
  );
}

const NOW = { colorKey: "inversion:0", role: "chordTone" } as const;
const NEXT = { colorKey: "inversion:1", role: "chordTone" } as const;

/** The key that sounds, large, and the one that comes next, each with the ink it has on the neck (J70). On a short window it stands in the title line (the header draws it there). */
export function KeyName(): ReactNode {
  const names = usePractice((s) => s.keys.names);
  const where = usePractice((s) => s.keys.where);
  const at = usePracticeBeat((b) => b.keyIndex);
  const here = at ?? 0;
  const now = names[here];
  // Where a key has several shapes the next one here is the next key: the neck shows the next shape.
  const next = [...names.slice(here + 1), ...names.slice(0, here)].find((name) => name !== now);
  return (
    <div className="practice-keyname" data-part="key-name" data-live="">
      <p className="practice-keyname-now" aria-label={now === undefined ? undefined : `Key ${now}`}>
        <Swatch {...NOW} />
        {now ?? ""}
      </p>
      {where[here] === undefined ? null : <p className="practice-keyname-where">{where[here]}</p>}
      {next === undefined ? null : (
        <p className="practice-keyname-next" data-part="next-key">
          <span className="practice-keyname-label">Next</span>
          <Swatch {...NEXT} />
          {next}
        </p>
      )}
    </div>
  );
}

function KeysStage(): ReactNode {
  const problem = usePractice((s) => s.drill.problem);
  const chord = usePractice((s) => s.keys.choice.thing.kind === "chord");
  const oneNote = usePractice((s) => s.keys.choice.thing.kind === "note");
  const short = useShort();
  return (
    <>
      {short ? null : <KeyName />}
      <KeysProblem />
      {problem === null ? <ExerciseNeck under={chord ? <KeyBoxes low={short} /> : undefined} whole={oneNote} /> : null}
    </>
  );
}

/** The page of the progressions, or the pattern with the slot that sounds and under it the song. */
function StrumStage(): ReactNode {
  const progression = usePractice((s) => s.strumming.progression);
  const problem = usePractice((s) => s.drill.problem);
  // One that is empty has its own words, in the place of the first chord.
  const empty = progression.song === null && progression.presetId === "own" && progression.chords.length === 0;
  return (
    <>
      {problem === null || empty ? null : (
        <p className="op-field-error" role="alert" data-part="pattern-error">
          {problem}
        </p>
      )}
      {progression.song === null ? (
        <ProgressionPage progression={progression} />
      ) : (
        <>
          <PatternGrid />
          <Song progression={progression} song={progression.song} />
        </>
      )}
    </>
  );
}

/** The click with its accents, under it everything it is made of, and the swinging arm in the room that is left. Over it are bar and time since the start, and a silent bar when it is one: they change once a bar and once a second. */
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
      <ClickSettings />
      <Arm />
    </>
  );
}
