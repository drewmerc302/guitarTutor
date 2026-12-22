import type { StrumGridVM } from "@gt/contracts";
import { memo, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Button, Checkbox, Choice, Heading, TextField } from "../../design";
import { ChordDiagram, StrumGrid } from "../../parts";
import { useCommands, usePractice, usePracticeBeat, type PracticeState } from "../../session";
import { ChordNow, ChordSaid, ProgressionLane } from "./Progression";
import { useFieldError } from "./Status";
import { useWidth } from "./useWidth";

type Patterns = PracticeState["strumming"]["patterns"];

/**
 * Strumming patterns: the list, the pattern as arrows and counts with the slot
 * that sounds marked, the chord, and a preview to hear it.
 */
export function Strumming(): ReactNode {
  const { patternId, patterns, grid, chordName, chord, sounding, what, progression } = usePractice((s) => s.strumming);
  const { practice } = useCommands();
  const [host, width] = useWidth<HTMLDivElement>();
  const [looked, setLooked] = useState(0);
  const [said, setSaid] = useState(false);
  const current = patterns.find((p) => p.id === patternId);
  const readable = grid.slots.length > 0;
  // A progression of another length keeps the chord looked at where it can be.
  const picked = progression === null ? 0 : Math.min(looked, Math.max(0, progression.chords.length - 1));
  const playable = readable && (what === "chord" || (progression !== null && progression.error === null));
  return (
    <div className="practice-strumming">
      <div className="practice-strum-head">
        <div>
          <Heading level={2} size={36}>
            {current?.name ?? "Pattern"}
          </Heading>
          {current === undefined ? null : <p className="practice-strum-level">{`Level ${String(current.level)} of ${String(Math.max(...patterns.map((p) => p.level)))}`}</p>}
        </div>
        <div className="practice-actions">
          <Button kind="solid" large disabled={!playable} onClick={() => practice.toggleStrumPreview()}>
            {sounding ? "Stop" : "Hear it"}
          </Button>
          <Button disabled={!playable} onClick={() => practice.openInPlayer("strumming")}>
            Open in player
          </Button>
          {what === "progression" ? (
            <Button disabled={!playable} onClick={() => practice.saveStrumProgression()}>
              Save to library
            </Button>
          ) : null}
        </div>
      </div>
      <Choice
        legend="What to strum"
        options={[
          { value: "chord", label: "One chord" },
          { value: "progression", label: "A progression" },
        ]}
        value={what}
        onChange={(next) => practice.setStrumWhat(next)}
      />
      {progression === null ? null : <ProgressionLane progression={progression} picked={picked} onPick={setLooked} />}
      {readable ? null : (
        <p className="op-field-error" data-part="pattern-error">
          This pattern could not be read. Choose another from the list.
        </p>
      )}
      <div ref={host} className="practice-grid">
        {readable ? <LiveGrid grid={grid} width={width} /> : null}
      </div>
      <div className="practice-strum-body">
        <PatternList patterns={patterns} patternId={patternId} />
        <div className="practice-strum-side">
          {progression === null ? (
            <>
              <ChordField name={chordName} />
              {chord === null ? <p>{`${chordName} cannot be played in this tuning.`}</p> : <ChordDiagram vm={chord} size="large" mode="play" />}
            </>
          ) : (
            <ChordNow progression={progression} picked={picked} />
          )}
          {current === undefined ? null : <Checkbox label="I can play this" checked={current.done} onChange={() => practice.toggleDone(current.id)} />}
          {progression === null ? null : (
            <>
              <Checkbox label="Say each chord as it changes" checked={said} onChange={setSaid} />
              <ChordSaid progression={progression} on={said} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** The grid, with the slot that sounds. It is the one part of this tool that moves with the clicks. */
function LiveGrid({ grid, width }: { readonly grid: StrumGridVM; readonly width: number }): ReactNode {
  const slot = usePracticeBeat((b) => b.strumSlot);
  const vm = useMemo(() => ({ ...grid, current: slot }), [grid, slot]);
  return <StrumGrid vm={vm} width={width} />;
}

/** The chord to strum, typed. It counts from Enter or on leaving the box; what is wrong with it is said under the box. */
function ChordField({ name }: { readonly name: string }): ReactNode {
  const { practice } = useCommands();
  const [draft, setDraft] = useState(name);
  const wrong = useFieldError();
  useEffect(() => setDraft(name), [name]);
  const commit = (): void => {
    const typed = draft.trim();
    if (typed === "" || typed === name) return;
    const r = practice.setStrumChord(typed);
    if (r.ok) wrong.clear();
    else if (r.field === "chord") wrong.show(r.message);
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        commit();
      }}
    >
      <TextField
        label="Chord"
        hint="Write it like Am7"
        value={draft}
        error={wrong.text}
        onChange={(value) => {
          setDraft(value);
          wrong.clear();
        }}
        onBlur={commit}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
      />
    </form>
  );
}

/** Every pattern, easiest first: one radio each, so the arrow keys move through them. Memoised: the sounding slot does not touch it. */
const PatternList = memo(function PatternList({ patterns, patternId }: { readonly patterns: Patterns; readonly patternId: string }): ReactNode {
  const { practice } = useCommands();
  const group = useId();
  return (
    <fieldset className="practice-patterns" data-part="patterns">
      <legend>Pattern</legend>
      <div className="practice-patterns-list">
        {patterns.map((p) => (
          <label key={p.id} className="practice-pattern">
            <input type="radio" name={group} checked={p.id === patternId} onChange={() => practice.setPattern(p.id)} />
            <span className="practice-pattern-row">
              <span className="practice-pattern-name">{p.name}</span>
              <span className="practice-pattern-level">{`Level ${String(p.level)}${p.done ? ", can play this" : ""}`}</span>
              {p.done ? (
                <span className="practice-pattern-tick" aria-hidden="true">
                  {"\u2713"}
                </span>
              ) : null}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
});
