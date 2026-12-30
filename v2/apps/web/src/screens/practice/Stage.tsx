import type { ReactNode } from "react";
import { Swatch } from "../../neck";
import { usePractice, usePracticeBeat, type DrillPace, type DrillThing } from "../../session";
import { KeyBoxes } from "../explore";
import { AccentGrid } from "./AccentGrid";
import { Arm } from "./Arm";
import { CountIn } from "./CountIn";
import { ClickSettings } from "./ClickSettings";
import { ExerciseNeck } from "./ExerciseNeck";
import { KeysProblem } from "./Problem";
import { ProgressionPage } from "./ProgressionPage";
import { TunerButton } from "./Tuner";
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

const KEYS = 12;
const TIMES: Readonly<Record<DrillPace, string>> = { 1: "one on each click", 2: "two to a click", 4: "four to a click" };

/** What is to be done, in one line. */
function whatToPlay(thing: DrillThing, now: string): string {
  if (thing.kind === "note") return `Play every marked ${now}, ${TIMES[thing.pace]}. Then the next key.`;
  if (thing.kind === "chord") return thing.pace === 1 ? "Strum each marked shape once, on the click." : `Strum the marked shape for ${String(thing.pace)} beats. Then the next one.`;
  return "Play the marked notes in the order of the tab. Then the next key, without stopping.";
}

/** The key that sounds, large, and the one that comes next, each with the ink it has on the neck (J70). On a short window it stands in the title line (the header draws it there). */
export function KeyName({ short = false }: { readonly short?: boolean }): ReactNode {
  const names = usePractice((s) => s.keys.names);
  const where = usePractice((s) => s.keys.where);
  const thing = usePractice((s) => s.keys.choice.thing);
  const at = usePracticeBeat((b) => b.keyIndex);
  const here = at ?? 0;
  const now = names[here];
  // Where a key has several shapes the next one here is the next key: the neck shows the next shape.
  // Which key of the twelve: a key may have several shapes, and the lap may go round again in another kind of chord.
  const key = names.slice(0, here + 1).filter((name, i) => name !== names[i - 1]).length;
  const next = [...names.slice(here + 1), ...names.slice(0, here)].find((name) => name !== now);
  return (
    <div className="practice-keyname" data-part="key-name" data-live="">
      <p className="practice-keyname-now" aria-label={now === undefined ? undefined : `Key ${now}`}>
        <Swatch {...NOW} />
        {now ?? ""}
      </p>
      {now === undefined ? null : <p className="practice-keyname-place" data-part="key-place">{`Key ${String(((key - 1) % KEYS) + 1)} of ${String(KEYS)}`}</p>}
      {where[here] === undefined ? null : <p className="practice-keyname-where">{where[here]}</p>}
      {next === undefined ? null : (
        <p className="practice-keyname-next" data-part="next-key">
          <span className="practice-keyname-label">Next</span>
          <Swatch {...NEXT} />
          {next}
        </p>
      )}
      {/* The other drills have it over their tab. */}
      {thing.kind === "chord" ? <CountIn at={0} /> : null}
      {now === undefined || short ? null : <p className="practice-keyname-how" data-part="how-to">{whatToPlay(thing, now)}</p>}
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

/** The page of the progressions. A song has a page of its own (SongPage.tsx). */
function StrumStage(): ReactNode {
  const progression = usePractice((s) => s.strumming.progression);
  const problem = usePractice((s) => s.drill.problem);
  // One that is empty has its own words, in the place of the first chord.
  const empty = progression.presetId === "own" && progression.chords.length === 0;
  return (
    <>
      {problem === null || empty ? null : (
        <p className="op-field-error" role="alert" data-part="pattern-error">
          {problem}
        </p>
      )}
      <ProgressionPage progression={progression} />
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
      <div className="practice-readout-row">
        <p className="practice-readout" data-part="readout" data-live="">
        <span className="practice-readout-bar">{running || bar > 0 ? `Bar ${String(Math.max(1, bar))}` : "Ready"}</span>
        <span className="practice-readout-time">{`${clockWords(elapsed)}${timer === null ? "" : ` of ${clockWords(timer)}`}`}</span>
        {running && silent ? <span className="practice-readout-silent">Silent bar</span> : null}
        </p>
        <TunerButton />
      </div>
      <AccentGrid />
      <ClickSettings />
      <Arm />
    </>
  );
}
