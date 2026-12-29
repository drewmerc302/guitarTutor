import type { ChordQualityId, KeyMode, NoteName } from "@gt/contracts";
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, Select, Stepper, TextField } from "../../design";
import { ChordDiagram, Sheet } from "../../parts";
import { useCommands, usePractice, usePracticeBeat, type Outcome, type ProgressionBox } from "../../session";
import { Chip, RadioChips } from "../explore";
import { Circle } from "./Circle";
import { PatternGrid } from "./PatternGrid";
import type { StrumProgression } from "./Progression";
import { ProgressionNeck, useNeckHeight } from "./ProgressionNeck";
import { useFieldError, useSay } from "./Status";

const LETTERS = ["C", "D", "E", "F", "G", "A", "B"];
const SEMITONES: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitch = (n: NoteName): number => ((SEMITONES[n.letter] ?? 0) + n.accidental + 12) % 12;
const barsWords = (n: number): string => `${String(n)} bar${n === 1 ? "" : "s"}`;
const sameNote = (a: NoteName, b: NoteName): boolean => a.letter === b.letter && a.accidental === b.accidental;

/** The two modes that have a button of their own. The others are beside the circle of fifths. */
const PLAIN: readonly { mode: KeyMode; label: string }[] = [
  { mode: "ionian", label: "Major" },
  { mode: "aeolian", label: "Minor" },
];

/** Adds a chord and says so; a refusal is given back. */
function useAdd(): (name: string) => Outcome {
  const { practice } = useCommands();
  const say = useSay();
  return (name) => {
    const r = practice.addProgressionChord(name);
    say(r.ok ? `Added ${name}` : r.message);
    return r;
  };
}

/**
 * The progressions, common ones and the player's own, on one page: the key, the chords of the key to add with a press,
 * a box for each chord with a mark for every bar it lasts, the strumming under them, and the chords on the neck. While
 * it plays the box of now is yellow and the next one has the heavier frame. A press on a box plays from it.
 */
export function ProgressionPage({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { chords, boxes, startAt } = progression;
  const sounding = usePracticeBeat((b) => b.strumChord);
  const at = sounding ?? startAt;
  const here = boxes.findIndex((b) => at >= b.from && at < b.from + b.bars);
  const after = boxes.length < 2 || here < 0 ? -1 : (here + 1) % boxes.length;
  const now = chords[at];
  const [room, neckHigh] = useNeckHeight(progression.neck.strings);
  return (
    <>
      <div className="practice-prog-top">
        <KeyRow progression={progression} />
        <AddRow progression={progression} />
        <NameRow progression={progression} />
      </div>
      <Boxes progression={progression} sounding={sounding} here={here} after={after} />
      <PatternGrid low />
      {/* Always there, for its height is measured from the start. */}
      <div ref={room} className="practice-neck-room">
        {now === undefined || neckHigh === 0 ? null : (
          <ProgressionNeck progression={progression} now={now} next={chords[boxes[after]?.from ?? -1] ?? null} sounding={sounding !== null} height={neckHigh} />
        )}
      </div>
    </>
  );
}

/** The twelve keys, major or minor, and the circle of fifths behind a button. */
function KeyRow({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { key: own, circle, keyLabel } = progression;
  const { practice } = useCommands();
  const say = useSay();
  const add = useAdd();
  const [open, setOpen] = useState(false);
  const keys = [...own.tonics].sort((a, b) => pitch(a.note) - pitch(b.note));
  const other = PLAIN.some((m) => m.mode === own.mode) ? undefined : own.modes.find((m) => m.value === own.mode);
  return (
    <div className="practice-prog-row" data-part="key">
      <p className="practice-caption" aria-hidden="true">
        Key
      </p>
      <RadioChips label="Key" className="practice-prog-keys">
        {keys.map((t) => (
          <Chip key={t.label} on={sameNote(t.note, own.tonic)} onClick={() => practice.setStrumKey(t.note, own.mode)}>
            {t.label}
          </Chip>
        ))}
      </RadioChips>
      <RadioChips label="Mode" className="practice-prog-keys">
        {[...PLAIN, ...(other === undefined ? [] : [{ mode: other.value, label: other.label }])].map((m) => (
          <Chip key={m.mode} on={m.mode === own.mode} onClick={() => practice.setStrumKey(own.tonic, m.mode)}>
            {m.label}
          </Chip>
        ))}
      </RadioChips>
      <div className="practice-prog-end">
        <Button aria-haspopup="dialog" onClick={() => setOpen(true)}>
          Circle of fifths
        </Button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Circle of fifths">
        <Circle
          wedges={circle}
          keyLabel={keyLabel}
          onAdd={add}
          onMove={(to, words) => {
            practice.setStrumKey(to.tonic, to.mode);
            say(`Moved to ${words}`);
          }}
        />
        <Select<KeyMode> label="Mode" list value={own.mode} options={own.modes} onChange={(mode) => practice.setStrumKey(own.tonic, mode)} />
      </Sheet>
    </div>
  );
}

/** The chords of the key, each added with one press, and the way to any other chord. */
function AddRow({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const add = useAdd();
  const [open, setOpen] = useState(false);
  return (
    <div className="practice-prog-row">
      <p className="practice-caption" aria-hidden="true">
        Press to add
      </p>
      <ul className="practice-prog-chords" aria-label={`Chords of ${progression.keyLabel}, press to add`} data-part="palette">
        {progression.palette.map((c) => (
          <li key={c.name}>
            <Button aria-label={`Add ${c.name}, ${c.numeral}`} onClick={() => add(c.name)}>
              <span className="practice-prog-name">{c.name}</span>
              <span className="practice-prog-numeral">{c.numeral}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Button aria-haspopup="dialog" aria-label="Other chord" onClick={() => setOpen(true)}>
        Other
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Another chord">
        <OtherChord progression={progression} onDone={() => setOpen(false)} />
      </Sheet>
    </div>
  );
}

/** A chord from outside the key: its root and its kind, or its name as it is written. */
function OtherChord({ progression, onDone }: { readonly progression: StrumProgression; readonly onDone: () => void }): ReactNode {
  const kinds = usePractice((s) => s.keys.chords);
  const add = useAdd();
  const roots = [...progression.key.tonics].sort((a, b) => pitch(a.note) - pitch(b.note));
  const [root, setRoot] = useState(roots.find((r) => sameNote(r.note, progression.key.tonic))?.label ?? LETTERS[0] ?? "C");
  const [kind, setKind] = useState<ChordQualityId>("7");
  const [typed, setTyped] = useState("");
  const error = useFieldError();
  const suffix = kind === "maj" ? "" : kind === "m" ? "m" : kind === "5" ? "5" : (kinds.find((k) => k.value === kind)?.label ?? "");
  const name = `${root}${suffix}`;
  const put = (chord: string): void => {
    const r = add(chord);
    if (r.ok) onDone();
    else error.show(r.message);
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    if (typed.trim() !== "") put(typed.trim());
  };
  return (
    <div className="practice-prog-other">
      <div>
        <p className="practice-caption" aria-hidden="true">
          Root
        </p>
        <RadioChips label="Root" className="practice-prog-keys">
          {roots.map((r) => (
            <Chip key={r.label} on={r.label === root} onClick={() => setRoot(r.label)}>
              {r.label}
            </Chip>
          ))}
        </RadioChips>
      </div>
      <div>
        <p className="practice-caption" aria-hidden="true">
          Kind
        </p>
        <RadioChips label="Kind" className="practice-prog-keys">
          {kinds.map((k) => (
            <Chip key={k.value} on={k.value === kind} onClick={() => setKind(k.value)}>
              {k.label}
            </Chip>
          ))}
        </RadioChips>
      </div>
      <Button large onClick={() => put(name)}>
        {`Add ${name}`}
      </Button>
      <form className="practice-prog-typed" onSubmit={submit}>
        <TextField
          label="Or type its name"
          placeholder="D/F#"
          value={typed}
          onChange={(v) => {
            setTyped(v);
            error.clear();
          }}
          maxLength={20}
          autoComplete="off"
          spellCheck={false}
          error={error.text}
        />
        <Button type="submit">Add</Button>
      </form>
    </div>
  );
}

const NONE = "";

/** What the boxes are, the common progressions to fill them with, and what is done with all of them. */
function NameRow({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { practice } = useCommands();
  const { boxes, name, presets, ownWaits } = progression;
  const say = useSay();
  return (
    <div className="practice-prog-row practice-prog-head">
      <h2 className="practice-prog-title" data-part="drill-name">
        {name}
      </h2>
      {/* It is what the boxes are filled from, not what they are: they can be changed after. */}
      <select
        className="op-input op-select practice-prog-presets"
        data-control="field"
        aria-label="Common progressions"
        value={NONE}
        onChange={(e) => {
          const chosen = e.target.value;
          if (chosen === NONE) return;
          const r = practice.setStrumProgression(chosen);
          say(r.ok ? `Now ${presets.find((p) => p.value === chosen)?.label ?? "your own progression"}` : r.message);
        }}
      >
        <option value={NONE}>Common progressions</option>
        {ownWaits ? <option value="own">Your own progression</option> : null}
        {presets.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>
      {boxes.length === 0 ? null : (
        <div className="practice-prog-end practice-prog-row">
          <Button onClick={practice.clearProgression}>Clear</Button>
          <Button onClick={() => practice.saveStrumProgression()}>Save</Button>
        </div>
      )}
    </div>
  );
}

/** A box for each chord, and after the last of the player's own a place for the next one. */
function Boxes({ progression, sounding, here, after }: { readonly progression: StrumProgression; readonly sounding: number | null; readonly here: number; readonly after: number }): ReactNode {
  const { practice } = useCommands();
  const say = useSay();
  const { boxes, startAt } = progression;
  const lane = useRef<HTMLOListElement>(null);
  const running = usePractice((s) => s.playing !== null);
  /** The box whose sheet is open. */
  const [editing, setEditing] = useState<number | null>(null);
  /** The box that takes the focus when one before it has gone. */
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const want = focus.current;
    if (want === null) return;
    focus.current = null;
    const left = lane.current?.querySelectorAll<HTMLElement>(".practice-box-remove");
    (left?.[Math.min(want, left.length - 1)] ?? document.querySelector<HTMLElement>('[data-part="palette"] button'))?.focus();
  }, [boxes]);
  const remove = (i: number): void => {
    focus.current = i;
    say(`Removed ${boxes[i]?.name ?? ""}`);
    practice.removeProgressionChord(i);
  };
  const edited = editing === null ? undefined : boxes[editing];
  return (
    <>
      <ol ref={lane} className="practice-chart" aria-label="Chords of the progression" data-part="chords" data-running={running ? "" : undefined}>
        {boxes.map((box, i) => {
          const place = sounding === null ? (i === here && startAt > 0 ? "start" : undefined) : i === here ? "now" : i === after ? "next" : undefined;
          return (
            <li key={`${String(i)} ${box.name}`} className="practice-box" data-at={place} aria-current={place === "now" ? "step" : undefined}>
              <button type="button" className="practice-box-play" aria-label={`Play from bar ${String(box.from + 1)}, ${box.name}, ${barsWords(box.bars)}`} onClick={() => practice.startProgressionAt(box.from)} />
              <p className="practice-box-head">
                <span className="practice-prog-name" data-part="name">
                  {box.name}
                </span>
                <span className="practice-prog-numeral" data-part="numeral">
                  {box.triad === null ? box.numeral : `${box.numeral}, as ${box.triad}`}
                </span>
                {place === undefined ? null : (
                  <span className="practice-box-tag" data-part="at">
                    {place === "now" ? "Now" : place === "next" ? "Next" : "Start"}
                  </span>
                )}
              </p>
              <button type="button" className="practice-box-remove" aria-label={`Remove ${box.name}, box ${String(i + 1)}`} onClick={() => remove(i)}>
                <span aria-hidden="true">{"\u2715"}</span>
              </button>
              {box.diagram === null ? (
                <p className="practice-box-none">{`${box.name} cannot be played in this tuning.`}</p>
              ) : (
                <div className="practice-box-shape">
                  <ChordDiagram vm={box.diagram} bare nameBeside />
                </div>
              )}
              <div className="practice-box-foot">
                <span className="practice-box-bars" data-part="bars" role="img" aria-label={barsWords(box.bars)}>
                  {Array.from({ length: box.bars }, (_, bar) => (
                    <span key={bar} data-done={place === "now" && sounding !== null && box.from + bar <= sounding ? "" : undefined} />
                  ))}
                </span>
                <button type="button" className="practice-box-edit" aria-haspopup="dialog" aria-label={`Edit ${box.name}, box ${String(i + 1)}`} onClick={() => setEditing(i)}>
                  Edit
                </button>
              </div>
            </li>
          );
        })}
        {boxes.length === 0 ? (
          <li className="practice-box-first" data-part="first-box">
            <span aria-hidden="true">{"\u2191"}</span>
            <strong>Press a chord above to start</strong>
            or pick a common progression
          </li>
        ) : progression.presetId === "own" ? (
          <li className="practice-box-next" data-part="next-box">
            <span aria-hidden="true">+</span>
            Next chord
          </li>
        ) : null}
      </ol>
      <Sheet open={edited !== undefined} onClose={() => setEditing(null)} title={edited === undefined ? "Edit" : `Edit ${edited.name}`}>
        {edited === undefined || editing === null ? null : (
          <EditBox
            box={edited}
            index={editing}
            boxes={boxes}
            onMoved={setEditing}
            onRemove={() => {
              setEditing(null);
              remove(editing);
            }}
          />
        )}
      </Sheet>
    </>
  );
}

/** Where the box ends up when it is put at `to`: beside the same chord it becomes one with it. */
function placeAfter(boxes: readonly ProgressionBox[], from: number, to: number): number {
  const rest = boxes.filter((_, i) => i !== from);
  // The two that were on either side of it may be one chord now, and count as one place less before it.
  const closed = rest[from - 1] !== undefined && rest[from - 1]?.name === rest[from]?.name && to > from ? 1 : 0;
  return Math.max(0, to - closed - (rest[to - 1]?.name === boxes[from]?.name ? 1 : 0));
}

/** What is set for one chord: how long it lasts, its shape, its place among the others. And the scales that fit it. */
function EditBox({ box, index, boxes, onMoved, onRemove }: { readonly box: ProgressionBox; readonly index: number; readonly boxes: readonly ProgressionBox[]; readonly onMoved: (to: number) => void; readonly onRemove: () => void }): ReactNode {
  const { practice } = useCommands();
  const say = useSay();
  const move = (by: -1 | 1): void => {
    const to = index + by;
    if (to < 0 || to >= boxes.length) return;
    practice.moveProgressionChord(index, to);
    say(`${box.name}, now ${String(to + 1)} of ${String(boxes.length)}`);
    onMoved(placeAfter(boxes, index, to));
  };
  return (
    <div className="practice-prog-edit" data-part="edit-box">
      {box.diagram === null ? null : <ChordDiagram vm={box.diagram} size="large" bare placed />}
      {box.shape === null ? null : (
        <div className="practice-prog-row">
          <Button onClick={() => practice.nextProgressionShape(index)}>Next shape</Button>
          <span data-part="shape">{`Shape ${String(box.shape.at)} of ${String(box.shape.of)}`}</span>
        </div>
      )}
      <Stepper
        label="How long it lasts"
        value={box.bars}
        min={1}
        max={Math.max(16, box.bars)}
        step={1}
        format={barsWords}
        onChange={(bars) => {
          const r = practice.setProgressionBars(index, bars);
          if (!r.ok) say(r.message);
        }}
      />
      <div className="practice-prog-row">
        <Button aria-disabled={index === 0 ? true : undefined} onClick={() => move(-1)}>
          Move earlier
        </Button>
        <Button aria-disabled={index === boxes.length - 1 ? true : undefined} onClick={() => move(1)}>
          Move later
        </Button>
        <Button onClick={onRemove}>Remove</Button>
      </div>
      {box.scales.length === 0 ? null : (
        <div>
          <p className="practice-caption">Scales that fit it</p>
          <ul>
            {box.scales.map((s) => (
              <li key={s} data-part="scale">
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
