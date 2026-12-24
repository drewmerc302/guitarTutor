import type { DegreeLabel, TriadInversion } from "@gt/contracts";
import { useState, type ReactNode } from "react";
import { Choice, ChoiceButton, Rail, Select, TextField, Toggle } from "../../design";
import { RootRow, TypeRows } from "./RootAndTypes";
import { heard } from "./say";
import { useSay } from "./Status";
import { NeckSetup } from "../setup";
import type { ExploreCommands, ExploreState, LensChoice, LensType } from "../../session";

const LENSES: readonly { type: LensType; label: string }[] = [
  { type: "scale", label: "Scale" },
  { type: "chord", label: "Chord" },
  { type: "arpeggio", label: "Arpeggio" },
  { type: "triads", label: "Triads" },
  { type: "intervals", label: "Intervals" },
];

interface RailProps {
  state: ExploreState;
  commands: ExploreCommands;
}

/** Show: one of five lenses, at the head of the rail in two rows of chips (DX-05). */
export function ShowChoice({ state, onType }: { state: ExploreState; onType(type: LensType): void }): ReactNode {
  return (
    <div className="explore-show">
      <Choice<LensType> legend="Show" chips options={LENSES.map(({ type, label }) => ({ value: type, label }))} value={state.type} onChange={onType} />
    </div>
  );
}

/**
 * The rail on the left (DX-05): Show, the key or root as twelve chips, the lens's types, its own settings, and the
 * labels. With a mouse it scrolls with the page; on touch, where its controls are taller than the window, it scrolls by
 * itself and the neck stays put (DX-10).
 */
export function LensRail({ state, commands, onType }: RailProps & { onType(type: LensType): void }): ReactNode {
  return (
    <Rail label="Choose" className="explore-rail">
      <ShowChoice state={state} onType={onType} />
      <Picker state={state} commands={commands} />
      <NeckSetup />
    </Rail>
  );
}

function Picker({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { choice } = state;
  switch (choice.type) {
    case "scale":
      return (
        <div className="explore-picker">
          <RootRow state={state} commands={commands} legend="Key" />
          <TypeRows state={state} commands={commands} legend="Scale" allNoun="scales" />
        </div>
      );
    case "chord":
    case "arpeggio":
    case "triads":
      return <ChordPicker state={state} commands={commands} choice={choice} />;
    case "intervals":
      return (
        <div className="explore-picker">
          <RootRow state={state} commands={commands} legend="Key" />
          <IntervalsPicker state={state} commands={commands} />
        </div>
      );
  }
}

const INVERSIONS: readonly { value: TriadInversion; label: string }[] = [
  { value: 0, label: "Root" },
  { value: 1, label: "1st" },
  { value: 2, label: "2nd" },
];

type ChordChoice = Extract<LensChoice, { type: "chord" | "arpeggio" | "triads" }>;

/** Chord, arpeggio and triads share a root row and the types; each adds its own settings. */
function ChordPicker({ state, commands, choice }: { state: ExploreState; commands: ExploreCommands; choice: ChordChoice }): ReactNode {
  const say = useSay();
  // What is on the neck now is the title: said once after a press.
  const sayTitle = (): void => say((s) => heard(s.title));
  return (
    <div className="explore-picker">
      <RootRow state={state} commands={commands} legend="Root" />
      <TypeRows state={state} commands={commands} legend="Type" allNoun="types" />
      {choice.type === "chord" && state.chordView === "neck" ? <Toggle label="Build a chord" checked={state.designer.active} onChange={commands.setDesigner} /> : null}
      {state.triads === null ? null : (
        <>
          <StringSets
            triads={state.triads}
            onChange={(strings) => {
              const outcome = commands.setStringSet(strings);
              sayTitle();
              return outcome;
            }}
          />
          {state.triads.stringSet === "all" ? (
            <Choice<TriadInversion>
              legend="Inversion"
              options={INVERSIONS}
              value={state.triads.inversion}
              onChange={(inversion) => {
                commands.setInversion(inversion);
                sayTitle();
              }}
            />
          ) : (
            <Toggle label="Compare inversions" checked={state.triads.compareInversions} onChange={commands.setCompareInversions} />
          )}
        </>
      )}
      {state.pickOrder === null ? null : (
        <Toggle
          label="Show pick order"
          checked={state.pickOrder}
          onChange={(on) => {
            commands.setPickOrder(on);
            say(() => heard(on ? "Notes numbered in pick order, low to high" : "Pick order off"));
          }}
        />
      )}
    </div>
  );
}

/** A string set is a tuple, which a list holds by its place. */
function StringSets({ triads, onChange }: { triads: NonNullable<ExploreState["triads"]>; onChange: ExploreCommands["setStringSet"] }): ReactNode {
  const chosen = String(triads.stringSet);
  const at = triads.stringSets.findIndex((s) => String(s.value) === chosen);
  return (
    <Select
      label="String set"
      chips
      options={triads.stringSets.map((s, i) => ({ value: String(i), label: s.label }))}
      value={String(Math.max(0, at))}
      onChange={(i) => {
        const to = triads.stringSets[Number(i)];
        if (to !== undefined) onChange(to.value);
      }}
    />
  );
}

/** Twelve chips, and the same set typed: "b3, 5, root". */
function IntervalsPicker({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const { chips, text, error } = state.intervals;
  // What was typed stays until the set changes some other way, even when it was refused.
  const [typed, setTyped] = useState<{ over: string; value: string } | null>(null);
  const value = typed !== null && typed.over === text ? typed.value : text;
  const apply = (): void => {
    if (typed !== null && typed.over === text && typed.value !== text) commands.setIntervalFilter(typed.value);
  };
  const toggle = (degree: DegreeLabel): void => {
    const degrees = chips.filter((c) => c.on !== (c.degree === degree)).map((c) => c.degree);
    commands.setLens({ type: "intervals", degrees });
  };
  return (
    <div className="explore-picker">
      <fieldset className="explore-chips">
        <legend>Intervals</legend>
        <div className="explore-chip-grid">
          {chips.map((c) => (
            <ChoiceButton key={c.degree} chip pressed={c.on} onClick={() => toggle(c.degree)}>
              {c.degree}
            </ChoiceButton>
          ))}
        </div>
      </fieldset>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <TextField
          label="Type the intervals"
          hint="For example b3, 5, root"
          value={value}
          error={error ?? undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(v) => setTyped({ over: text, value: v })}
          onBlur={apply}
        />
      </form>
    </div>
  );
}
