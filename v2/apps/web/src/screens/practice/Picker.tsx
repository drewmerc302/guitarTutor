import type { ChordQualityId, NoteName, ScaleId } from "@gt/contracts";
import { useState, type ReactNode } from "react";
import { Button, Choice, Select } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, type DrillArea, type DrillBars, type DrillKind, type DrillOrder, type DrillSystem, type DrillThing } from "../../session";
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
  { value: "note", label: "A note" },
  { value: "chord", label: "A chord" },
  { value: "scale", label: "A scale" },
  { value: "arpeggio", label: "An arpeggio" },
];

const ORDERS: readonly { value: DrillOrder; label: string }[] = [
  { value: "fourths", label: "Fourths" },
  { value: "fifths", label: "Fifths" },
  { value: "half-steps", label: "Half steps" },
];

const BARS: readonly { value: DrillBars; label: string }[] = [
  { value: 1, label: "1 bar" },
  { value: 2, label: "2 bars" },
  { value: 4, label: "4 bars" },
];

/** Through the keys (J70): what goes round, in what order, how long in each key, and where it starts. */
function KeysForm(): ReactNode {
  const keys = usePractice((s) => s.keys);
  const { practice } = useCommands();
  const { thing, order, bars, start } = keys.choice;
  const choose = (kind: DrillThing["kind"]): void => {
    if (kind !== thing.kind) practice.setKeys({ thing: keys.last[kind] });
  };
  return (
    <div className="practice-form" data-part="keys-form">
      <Choice legend="What goes through the keys" chips options={THINGS} value={thing.kind} onChange={choose} />
      {thing.kind === "note" ? <Choice<DrillArea> legend="Part of the neck" chips options={keys.areas} value={thing.area ?? "each"} onChange={(area) => practice.setKeys({ thing: { kind: "note", area } })} /> : null}
      {thing.kind === "chord" ? (
        <Select<ChordQualityId> label="Chord" options={keys.chords} value={thing.quality} onChange={(quality) => practice.setKeys({ thing: { kind: "chord", quality } })} />
      ) : null}
      {thing.kind === "arpeggio" ? (
        <Select<ChordQualityId> label="Arpeggio" options={keys.arpeggios} value={thing.quality} onChange={(quality) => practice.setKeys({ thing: { kind: "arpeggio", quality } })} />
      ) : null}
      {thing.kind === "scale" ? (
        <>
          <Select<ScaleId> label="Scale" options={keys.scales} value={thing.scale} onChange={(scale) => practice.setKeys({ thing: { ...thing, scale } })} />
          <Choice<DrillSystem> legend="Positions" chips options={keys.systems} value={thing.system} onChange={(system) => practice.setKeys({ thing: { ...thing, system, position: "" } })} />
          {keys.positions.length === 0 ? null : (
            <Select label="Position" chips options={keys.positions} value={thing.position} onChange={(position) => practice.setKeys({ thing: { ...thing, position } })} />
          )}
        </>
      ) : null}
      <Choice legend="Order" options={ORDERS} value={order} onChange={(next) => practice.setKeys({ order: next })} />
      <Choice legend="Bars in each key" options={BARS} value={bars} onChange={(next) => practice.setKeys({ bars: next })} />
      <Select
        label="Start in"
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
