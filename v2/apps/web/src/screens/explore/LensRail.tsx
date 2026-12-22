import type { DegreeLabel, NoteName } from "@gt/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Choice, ChoiceButton, Readout, Select, TextField, Toggle } from "../../design";
import { Sheet } from "../../parts";
import { RootRow, TypeRows } from "./RootAndTypes";
import { NeckSetup } from "../setup";
import type { ExploreCommands, ExploreState, LensChoice, LensType, OverlayChoice } from "../../session";

const LENSES: readonly { type: LensType; label: string }[] = [
  { type: "scale", label: "Scale" },
  { type: "chord", label: "Chord" },
  { type: "arpeggio", label: "Arpeggio" },
  { type: "triads", label: "Triads" },
  { type: "intervals", label: "Intervals" },
];

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/** The root of a lens as the pickers say it: the key's own note when none is chosen. */
function rootLabel(roots: ExploreState["roots"], root: NoteName | undefined): string {
  return (roots.find((r) => root !== undefined && sameNote(r.note, root)) ?? roots[0])?.label ?? "";
}

interface RailProps {
  state: ExploreState;
  commands: ExploreCommands;
  /** Shows the lens of this kind, as it was last chosen or else a first one. */
  onType(type: LensType): void;
  /** On a phone under the chart, the rail comes in two parts: the root and the way back to the neck above the chart, the rest below it, so that the first box is on the first screen (UX-12n). On a tablet the overlay and the labels ("bottom") come under the neck and its position, so that the neck and the position are in the window together ("top" is the rest). */
  split?: "head" | "tail" | "top" | "bottom";
}

/**
 * The lens rail: the kind of lens, its own picker, and the one lens that can be
 * laid over it. The key note of a scale is first; tuning and capo are Settings.
 */
export function LensRail({ state, commands, onType, split }: RailProps): ReactNode {
  if (split === "head") {
    return (
      <div className="explore-rail explore-rail-head">
        <RootRow state={state} commands={commands} legend="Root" />
        <Button onClick={() => commands.setChordView("neck")}>Show on the neck</Button>
      </div>
    );
  }
  if (split === "bottom") {
    return (
      <div className="explore-rail explore-rail-bottom">
        <Overlay state={state} commands={commands} />
        <NeckSetup />
      </div>
    );
  }
  return (
    <div className="explore-rail">
      <div className="explore-lens">
        <Choice<LensType> legend="Show" options={LENSES.map(({ type, label }) => ({ value: type, label }))} value={state.type} onChange={onType} />
      </div>
      {split === "tail" ? null : <Picker state={state} commands={commands} />}
      {split === "top" ? null : (
        <>
          <Overlay state={state} commands={commands} />
          <NeckSetup />
        </>
      )}
    </div>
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

type ChordChoice = Extract<LensChoice, { type: "chord" | "arpeggio" | "triads" }>;

/** Chord, arpeggio and triads share a root row and the types; each adds its own settings. */
function ChordPicker({ state, commands, choice }: { state: ExploreState; commands: ExploreCommands; choice: ChordChoice }): ReactNode {
  return (
    <div className="explore-picker">
      <RootRow state={state} commands={commands} legend="Root" />
      <TypeRows state={state} commands={commands} legend="Type" allNoun="types" />
      {choice.type === "chord" && state.chordView === "neck" ? <Toggle label="Build a chord" checked={state.designer.active} onChange={commands.setDesigner} /> : null}
      {state.triads === null ? null : (
        <>
          <StringSets triads={state.triads} onChange={commands.setStringSet} />
          <Toggle label="Compare inversions" checked={state.triads.compareInversions} onChange={commands.setCompareInversions} />
        </>
      )}
    </div>
  );
}

/** A string set is a tuple, which a list holds by its place. */
function StringSets({ triads, onChange }: { triads: NonNullable<ExploreState["triads"]>; onChange: ExploreCommands["setStringSet"] }): ReactNode {
  const at = triads.stringSets.findIndex((s) => s.value.every((n, i) => n === triads.stringSet[i]));
  return (
    <Select
      label="String set"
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
            <ChoiceButton key={c.degree} pressed={c.on} onClick={() => toggle(c.degree)}>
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

/** One lens over the first: a scale or a chord, in a sheet. */
function Overlay({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const [open, setOpen] = useState(false);
  const { overlay } = state;
  // The button that opens the sheet is not always the one that is there when it closes: after a pick Add becomes Change, and after Remove it is Add again. The focus goes to whichever is there, never to the page.
  const area = useRef<HTMLDivElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (!back.current || open) return;
    back.current = false;
    area.current?.querySelector<HTMLElement>("[data-overlay-open]")?.focus();
  });
  const close = (): void => {
    back.current = true;
    setOpen(false);
  };
  return (
    <div className="explore-overlay" ref={area}>
      {overlay === null ? (
        <Button data-overlay-open="" onClick={() => setOpen(true)}>
          Add overlay
        </Button>
      ) : (
        <>
          <Readout caption="Over it" className="explore-overlay-title">
            {overlay.title}
          </Readout>
          <div className="explore-row">
            <Button data-overlay-open="" onClick={() => setOpen(true)}>
              Change overlay
            </Button>
            <Button
              onClick={() => {
                back.current = true;
                commands.clearOverlay();
              }}
            >
              Remove overlay
            </Button>
          </div>
        </>
      )}
      <Sheet open={open} onClose={close} title="Overlay">
        <OverlayPicker state={state} commands={commands} />
      </Sheet>
    </div>
  );
}

const NONE = "";

function OverlayPicker({ state, commands }: { state: ExploreState; commands: ExploreCommands }): ReactNode {
  const choice: OverlayChoice | undefined = state.overlay?.choice;
  const chord = choice?.type === "chord" ? choice : undefined;
  const set = (next: OverlayChoice): void => {
    commands.setOverlay(next);
  };
  return (
    <div className="explore-picker">
      <p className="explore-hint">Lay a second scale or chord over the first. Cyan is the first, yellow the second, green where they meet.</p>
      <Select
        label="Scale"
        options={[{ value: NONE, label: "Choose a scale" }, ...state.picker.scales.map((s) => ({ value: s.id as string, label: s.name }))]}
        value={choice?.type === "scale" ? choice.scale : NONE}
        onChange={(id) => {
          const scale = state.picker.scales.find((s) => s.id === id);
          if (scale !== undefined) set({ type: "scale", scale: scale.id });
        }}
      />
      <Select
        label="Chord type"
        options={[{ value: NONE, label: "Choose a chord type" }, ...state.qualities.map((q) => ({ value: q.value as string, label: q.label }))]}
        value={chord?.quality ?? NONE}
        onChange={(id) => {
          const quality = state.qualities.find((q) => q.value === id);
          if (quality !== undefined) set(chord?.root === undefined ? { type: "chord", quality: quality.value } : { type: "chord", root: chord.root, quality: quality.value });
        }}
      />
      {chord === undefined ? null : (
        <Select
          label="Chord root"
          options={state.roots.map((r) => ({ value: r.label, label: r.label }))}
          value={rootLabel(state.roots, chord.root)}
          onChange={(l) => {
            const root = state.roots.find((r) => r.label === l);
            if (root !== undefined) set({ type: "chord", root: root.note, quality: chord.quality });
          }}
        />
      )}
    </div>
  );
}
