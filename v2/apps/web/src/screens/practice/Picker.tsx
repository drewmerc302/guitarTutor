import type { ChordQualityId, NoteName, ScaleId } from "@gt/contracts";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, Choice, Heading, Select, widest } from "../../design";
import { Sheet } from "../../parts";
import { useCommands, usePractice, type DrillBars, type DrillKind, type DrillOrder, type DrillSystem, type DrillThing } from "../../session";
import { ClickSettings } from "./ClickSettings";
import { useSay } from "./Status";
import { StrumWhat } from "./StrumSetup";
import { bpmWords } from "./words";

const KINDS: readonly { value: DrillKind; label: string }[] = [
  { value: "scale", label: "A scale or arpeggio" },
  { value: "strumming", label: "Strumming" },
  { value: "keys", label: "Through the keys" },
  { value: "click", label: "Just a click" },
];

const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/**
 * Change (UX-04a rule 3): the drills practiced before, to pick up again where they left off, and the four kinds of
 * drill to start something new. What is chosen is on the page at once; Done only closes the sheet.
 */
export function Picker({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }): ReactNode {
  return (
    <Sheet open={open} onClose={onClose} title="Change what you practice">
      <PickerBody onClose={onClose} />
    </Sheet>
  );
}

function PickerBody({ onClose }: { readonly onClose: () => void }): ReactNode {
  const recent = usePractice((s) => s.recent);
  const kind = usePractice((s) => s.drill.kind);
  const { practice } = useCommands();
  // The form of the drill on the page shows at once, so that what it is made of can be changed; a kind chosen here shows its own.
  const [chosen, setSetting] = useState<DrillKind | null>(null);
  const setting = chosen ?? kind;
  // The sheet is modal, so what it says is said inside it: what the drill is now, when a choice here changes it.
  const title = usePractice((s) => s.drill.title);
  const titled = useRef(title);
  const [now, setNow] = useState("");
  useEffect(() => {
    if (titled.current === title) return;
    titled.current = title;
    setNow(`Now practicing ${title}`);
  }, [title]);
  const say = useSay();
  return (
    <div className="practice-picker" data-part="picker">
      <p className="op-hidden" role="status">
        {now}
      </p>
      {recent.length === 0 ? null : (
        <section className="practice-picker-recent" aria-labelledby="practice-recent">
          <Heading level={3} size={24}>
            <span id="practice-recent">Pick up again</span>
          </Heading>
          <ul>
            {recent.map((d) => (
              <li key={d.id}>
                <Button
                  onClick={() => {
                    practice.pickRecent(d.id);
                    say(`Now practicing ${d.title} at ${bpmWords(d.tempo)}`);
                    onClose();
                  }}
                >
                  <span className="practice-recent-title">{d.title}</span>
                  <span className="practice-recent-tempo">{bpmWords(d.tempo)}</span>
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="practice-picker-new" aria-labelledby="practice-new">
        <Heading level={3} size={24}>
          <span id="practice-new">Start something new</span>
        </Heading>
        <Choice
          legend="Kind of drill"
          options={KINDS}
          value={setting}
          onChange={(next) => {
            practice.changeDrill(next);
            setSetting(next);
          }}
        />
        {setting === "scale" ? <ScaleForm /> : null}
        {setting === "strumming" ? <StrumForm /> : null}
        {setting === "keys" ? <KeysForm /> : null}
        {setting === "click" ? <ClickSettings /> : null}
        <Button onClick={onClose}>Done</Button>
      </section>
    </div>
  );
}

function ScaleForm(): ReactNode {
  const { root, lensTitle, pick } = usePractice((s) => s.exercise);
  const { practice } = useCommands();
  const { type } = pick;
  const [shape, setShape] = useState<"scale" | "arpeggio">(type === "arpeggio" ? "arpeggio" : "scale");
  const other = type !== "scale" && type !== "arpeggio";
  return (
    <div className="practice-form" data-part="scale-form">
      {other ? <p className="practice-hint">{`From Explore: ${lensTitle}. Choose a scale or arpeggio to change it.`}</p> : null}
      <Select
        label="Root"
        options={root.notes.map((n) => ({ value: n.label, label: n.label }))}
        value={root.label}
        onChange={(label) => {
          const found = root.notes.find((n) => n.label === label);
          if (found !== undefined) practice.setExerciseRoot(found.note);
        }}
      />
      <Choice
        legend="Kind"
        options={[
          { value: "scale", label: "Scale" },
          { value: "arpeggio", label: "Arpeggio" },
        ]}
        value={other ? shape : type === "arpeggio" ? "arpeggio" : "scale"}
        onChange={(next) => {
          setShape(next);
          if (next === "scale") practice.setExerciseLens({ type: "scale", scale: pick.scale.value });
          else practice.setExerciseLens({ type: "arpeggio", quality: pick.arpeggio.value });
        }}
      />
      {type === "arpeggio" ? (
        <Select<ChordQualityId> label="Arpeggio" options={pick.arpeggio.options} value={pick.arpeggio.value} onChange={(quality) => practice.setExerciseLens({ type: "arpeggio", quality })} />
      ) : (
        <Select<ScaleId> label="Scale" options={pick.scale.options} value={pick.scale.value} onChange={(scale) => practice.setExerciseLens({ type: "scale", scale })} />
      )}
      <Select label="Positions" options={pick.systems} value={pick.system} onChange={(system) => practice.setExerciseSystem(system)} />
      {pick.position.count > 0 ? (
        <div className="practice-step-position" role="group" aria-label="Position">
          <Button aria-label="Previous position" onClick={() => practice.stepExercisePosition(-1)}>
            Previous
          </Button>
          <span
            className="practice-position-name"
            data-live=""
            data-widest={widest(pick.position.labels.map((name) => `${name}, ${String(pick.position.count)} of ${String(pick.position.count)}`))}
          >
            {`${pick.position.label ?? "Position"}, ${String(pick.position.index + 1)} of ${String(pick.position.count)}`}
          </span>
          <Button aria-label="Next position" onClick={() => practice.stepExercisePosition(1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function StrumForm(): ReactNode {
  return (
    <div className="practice-form" data-part="strum-form">
      <StrumWhat />
    </div>
  );
}

const THINGS: readonly { value: DrillThing["kind"]; label: string }[] = [
  { value: "note", label: "A note" },
  { value: "chord", label: "A chord" },
  { value: "arpeggio", label: "An arpeggio" },
  { value: "scale", label: "A scale" },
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
  const first = (list: readonly { value: ChordQualityId }[], fallback: ChordQualityId): ChordQualityId => list[0]?.value ?? fallback;
  const choose = (kind: DrillThing["kind"]): void => {
    if (kind === thing.kind) return;
    if (kind === "note") practice.setKeys({ thing: { kind: "note" } });
    else if (kind === "chord") practice.setKeys({ thing: { kind: "chord", quality: first(keys.chords, "maj") } });
    else if (kind === "arpeggio") practice.setKeys({ thing: { kind: "arpeggio", quality: first(keys.arpeggios, "maj") } });
    else practice.setKeys({ thing: { kind: "scale", scale: keys.scales[0]?.value ?? "minor-pentatonic", system: "box", position: "" } });
  };
  return (
    <div className="practice-form" data-part="keys-form">
      <Choice legend="What goes through the keys" options={THINGS} value={thing.kind} onChange={choose} />
      {thing.kind === "chord" ? (
        <Select<ChordQualityId> label="Chord" options={keys.chords} value={thing.quality} onChange={(quality) => practice.setKeys({ thing: { kind: "chord", quality } })} />
      ) : null}
      {thing.kind === "arpeggio" ? (
        <Select<ChordQualityId> label="Arpeggio" options={keys.arpeggios} value={thing.quality} onChange={(quality) => practice.setKeys({ thing: { kind: "arpeggio", quality } })} />
      ) : null}
      {thing.kind === "scale" ? (
        <>
          <Select<ScaleId> label="Scale" options={keys.scales} value={thing.scale} onChange={(scale) => practice.setKeys({ thing: { ...thing, scale } })} />
          <Choice<DrillSystem> legend="Positions" options={keys.systems} value={thing.system} onChange={(system) => practice.setKeys({ thing: { ...thing, system, position: "" } })} />
          {keys.positions.length === 0 ? null : (
            <Select label="Position" options={keys.positions} value={thing.position} onChange={(position) => practice.setKeys({ thing: { ...thing, position } })} />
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
