import type { TriadInversion } from "@gt/contracts";
import type { ReactNode } from "react";
import { Choice, ListRow, ListRows, Select, Toggle, useLists } from "../../design";
import { RootRow, TypeRows } from "./RootAndTypes";
import { heard } from "./say";
import { useSay } from "./Status";
import type { ExploreCommands, ExploreState, LensChoice } from "../../session";

/** The key or root as twelve chips, the lens's types and its own settings. */
export function LensPicker({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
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

/** The intervals by name, one at a time: a press puts it on the neck and sounds it. */
function IntervalsPicker({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  if (useLists()) {
    const { list } = state.intervals;
    const picked = list.find((i) => i.on)?.degree ?? "";
    return (
      <Select
        label="Interval"
        // A view that was kept with several has none of them picked.
        options={[...(picked === "" ? [{ value: "", label: "Several" }] : []), ...list.map((i) => ({ value: i.degree, label: `${i.number} ${i.name}` }))]}
        value={picked}
        onChange={(degree) => {
          const to = list.find((i) => i.degree === degree);
          if (to !== undefined) commands.pickInterval(to.degree);
        }}
      />
    );
  }
  return (
    <div className="explore-types" data-types="">
      <p className="explore-legend" aria-hidden="true">
        Interval
      </p>
      <ListRows label="Interval">
        {state.intervals.list.map((i) => (
          <ListRow key={i.degree} pressed={i.on} onClick={() => commands.pickInterval(i.degree)}>
            <span className="explore-interval">
              <b>{i.number}</b> <span>{i.name}</span>
            </span>
          </ListRow>
        ))}
      </ListRows>
    </div>
  );
}
