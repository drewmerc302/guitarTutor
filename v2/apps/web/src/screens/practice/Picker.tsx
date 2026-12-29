import type { ChordQualityId, NoteName, ScaleId } from "@gt/contracts";
import { useState, type ReactNode } from "react";
import { Button, Choice, Select, Toggle } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, type DrillChordShape, type DrillKind, type DrillOrder, type DrillPace, type DrillSystem, type DrillThing } from "../../session";
import { StrumHow } from "./HowToPlay";
import { ProgressionLane } from "./Progression";
import { useSay } from "./Status";
import { bpmWords } from "./words";

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/** Pick up again (UX-04a rule 3): the drills practiced before, each where it was left off. Nothing before there is one. */
export function PickUpAgain(): ReactNode {
  const recent = usePractice((s) => s.recent);
  const { practice } = useCommands();
  const [open, setOpen] = useState(false);
  const say = useSay();
  if (recent.length === 0) return null;
  return (
    <>
      <Button aria-haspopup="dialog" data-part="pick-up" onClick={() => setOpen(true)}>
        Pick up again
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Pick up again">
        <div className="practice-picker" data-part="picker">
          <div className="practice-picker-recent">
            <ul>
              {recent.map((d) => (
                <li key={d.id}>
                  <Button
                    onClick={() => {
                      practice.pickRecent(d.id);
                      say(`Now practicing ${d.title} at ${bpmWords(d.tempo)}`);
                      setOpen(false);
                    }}
                  >
                    <span className="practice-recent-title">{d.title}</span>
                    <span className="practice-recent-tempo">{bpmWords(d.tempo)}</span>
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Sheet>
    </>
  );
}

/** The rail of a drill that is not made from the neck: everything it is made of. What the click is made of is on its page. */
export function DrillPicker({ kind }: { readonly kind: Exclude<DrillKind, "scale"> }): ReactNode {
  const progression = usePractice((s) => s.strumming.progression);
  return (
    <div className="practice-rail">
      {kind === "strumming" ? (
        <>
          <div className="practice-form" data-part="strum-form">
            <ProgressionLane progression={progression} />
          </div>
          <StrumHow spoken />
        </>
      ) : kind === "keys" ? (
        <KeysForm />
      ) : null}
    </div>
  );
}

const THINGS: readonly { value: DrillThing["kind"]; label: string }[] = [
  { value: "note", label: "Notes" },
  { value: "chord", label: "Chords" },
  { value: "scale", label: "Scales" },
  { value: "arpeggio", label: "Arpeggios" },
  { value: "lick", label: "Blues lick" },
];

const ORDERS: readonly { value: DrillOrder; label: string }[] = [
  { value: "fourths", label: "Cycle 4" },
  { value: "fifths", label: "Fifths" },
  { value: "half-steps", label: "Half steps" },
];

const PLACES = [
  { value: "neck", label: "Up the neck" },
  { value: "string", label: "On one string" },
] as const;

const CHORD_SHAPES: readonly { value: DrillChordShape; label: string }[] = [
  { value: "up", label: "Up the neck" },
  { value: "E", label: "Root on string 6" },
  { value: "A", label: "Root on string 5" },
  { value: "near", label: "Nearest" },
];

const ARPEGGIO_SHAPES: readonly { value: Extract<DrillThing, { kind: "arpeggio" }>["shape"]; label: string }[] = [
  { value: "up", label: "Up the neck" },
  { value: "C", label: "C" },
  { value: "A", label: "A" },
  { value: "G", label: "G" },
  { value: "E", label: "E" },
  { value: "D", label: "D" },
];

const PACES: readonly { value: DrillPace; label: string }[] = [
  { value: 1, label: "1" },
  { value: 2, label: "2" },
  { value: 4, label: "4" },
];

/** Through the keys (J70): what goes round, where on the neck, how fast, in what order, and where it starts. */
function KeysForm(): ReactNode {
  const keys = usePractice((s) => s.keys);
  const { practice } = useCommands();
  const { thing, order, start } = keys.choice;
  const set = (next: DrillThing): void => {
    practice.setKeys({ thing: next });
  };
  const choose = (kind: DrillThing["kind"]): void => {
    if (kind !== thing.kind) set(keys.last[kind]);
  };
  return (
    <div className="practice-form" data-part="keys-form">
      <Choice legend="What goes through the keys" chips options={THINGS} value={thing.kind} onChange={choose} />
      {thing.kind === "note" ? (
        <>
          <Choice legend="Where" chips options={PLACES} value={thing.string === undefined ? "neck" : "string"} onChange={(where) => set({ kind: "note", pace: thing.pace, ...(where === "string" ? { string: Number(keys.strings[0]?.value ?? 1) } : {}) })} />
          {thing.string === undefined ? null : <Choice legend="String" chips options={keys.strings} value={String(thing.string)} onChange={(string) => set({ ...thing, string: Number(string) })} />}
        </>
      ) : null}
      {thing.kind === "chord" ? (
        <>
          <Choice<DrillChordShape> legend="Shape" chips options={CHORD_SHAPES} value={thing.shape} onChange={(shape) => set({ ...thing, shape })} />
          {thing.turn === true && thing.shape !== "near" ? null : <Select<ChordQualityId> label="Chord" options={keys.chords} value={thing.quality} onChange={(quality) => set({ ...thing, quality })} />}
          {keys.turns.length === 0 ? null : <Toggle label="One kind after another" checked={thing.turn === true} onChange={(turn) => set({ ...thing, turn })} />}
          {keys.turns.length === 0 || thing.turn !== true ? null : <p className="op-field-hint">{`A lap of the keys in each: ${keys.turns.join(", ")}.`}</p>}
        </>
      ) : null}
      {thing.kind === "arpeggio" ? (
        <>
          <Select<ChordQualityId> label="Arpeggio" options={keys.arpeggios} value={thing.quality} onChange={(quality) => set({ ...thing, quality })} />
          <Choice legend="Shape" chips options={ARPEGGIO_SHAPES} value={thing.shape} onChange={(shape) => set({ ...thing, shape })} />
        </>
      ) : null}
      {thing.kind === "scale" ? (
        <>
          <Select<ScaleId> label="Scale" options={keys.scales} value={thing.scale} onChange={(scale) => set({ ...thing, scale })} />
          <Choice<DrillSystem> legend="Positions" chips options={keys.systems} value={thing.system} onChange={(system) => set({ ...thing, system })} />
          {keys.positions.length === 0 ? null : <Select label="Position" chips options={keys.positions} value={thing.position} onChange={(position) => set({ ...thing, position })} />}
        </>
      ) : null}
      {thing.kind === "lick" ? null : <Choice<DrillPace> legend={thing.kind === "chord" ? "Beats on each chord" : "Notes to a beat"} options={PACES} value={thing.pace} onChange={(pace) => set({ ...thing, pace })} />}
      <Choice legend="Order" options={ORDERS} value={order} onChange={(next) => practice.setKeys({ order: next })} />
      <Select
        label="Start on"
        options={keys.roots.map((r) => ({ value: r.label, label: r.label }))}
        value={keys.roots.find((r) => sameNote(r.note, start))?.label ?? ""}
        onChange={(label) => {
          const found = keys.roots.find((r) => r.label === label);
          if (found !== undefined) practice.setKeys({ start: found.note });
        }}
      />
      {keys.error === null ? null : (
        <p className="op-field-error" role="alert" data-part="keys-error">
          {keys.error}
        </p>
      )}
    </div>
  );
}
