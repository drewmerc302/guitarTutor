import type { ChordQualityId, KeyMode, NoteName } from "@gt/contracts";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Button, ChoiceButton, Glyph, inertWhen, Select, Stepper, TextField, Tick, useDensity } from "../../design";
import { safeText } from "../../design/text";
import { ChordDiagram, Sheet } from "../../parts";
import { BAND_STEP, MAX_BARS, useCommands, usePractice, usePracticeBeat, useShell, type Outcome, type ProgressionBox } from "../../session";
import { Chip, RadioChips } from "../explore";
import { DragMark, dropMark, useChordDrag, type ChordDrag } from "./chordDrag";
import { Circle } from "./Circle";
import { PatternGrid } from "./PatternGrid";
import type { StrumProgression } from "./Progression";
import { ProgressionNeck, useNeckHeight } from "./ProgressionNeck";
import { SaveHere } from "./SaveHere";
import { useFieldError, useSay } from "./Status";
import { useThin } from "./useWidth";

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

/** Says what was done, or why not. That the progression is full has a notice, which says it by itself. */
function useSayDone(): (r: Outcome, done: string) => void {
  const say = useSay();
  return (r, done) => {
    if (r.ok) say(done);
    else if (r.reason !== "too-many-chords") say(r.message);
  };
}

/** Pins the shape of a box, or lets go of it where it is the pinned one, and says so. */
function usePin(): (box: ProgressionBox, index: number) => void {
  const { practice } = useCommands();
  const sayDone = useSayDone();
  const say = useSay();
  return (box, index) => {
    if (!box.pinned) {
      sayDone(practice.pinProgressionShape(index), `Pinned ${box.name}. The other chords are near it`);
      return;
    }
    practice.unpinProgressionShape();
    say(`Unpinned ${box.name}`);
  };
}

/** Adds a chord, at the end or before a box, and says so; a refusal is given back. */
function useAdd(): (name: string, at?: number) => Outcome {
  const { practice } = useCommands();
  const sayDone = useSayDone();
  return (name, at) => {
    const r = practice.addProgressionChord(name, at);
    sayDone(r, `Added ${name}`);
    return r;
  };
}

/**
 * The progressions, common ones and the player's own, on one page: the key, the chords of the key to add with a press,
 * a box for each chord with a mark for every bar it lasts, the strumming under them, and the chords on the neck. While
 * it plays the box of now is yellow and the next one has the heavier frame. A press on a box plays from it; a box is
 * dragged to another place, and a chord of the key in among the boxes.
 */
export function ProgressionPage({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { chords, boxes, startAt } = progression;
  const sounding = usePracticeBeat((b) => b.strumChord);
  const at = sounding ?? startAt;
  const here = boxes.findIndex((b) => at >= b.from && at < b.from + b.bars);
  const after = boxes.length < 2 || here < 0 ? -1 : (here + 1) % boxes.length;
  const now = chords[at];
  // The next chord comes onto the neck in the last bar of this one: it says that a change is coming, and is in the way before that.
  const box = boxes[here];
  const coming = box !== undefined && at === box.from + box.bars - 1 ? chords[boxes[after]?.from ?? -1] : undefined;
  const [room, neckHigh] = useNeckHeight(progression.neck.strings);
  const { practice } = useCommands();
  const say = useSay();
  const add = useAdd();
  const thin = useThin();
  const drag = useChordDrag((chord, gap) => {
    if (chord.box === null) {
      add(chord.name, gap);
      return;
    }
    // Its own place is empty by then, and those after it one earlier.
    const to = gap > chord.box ? gap - 1 : gap;
    if (to === chord.box) return;
    practice.moveProgressionChord(chord.box, to);
    say(`${chord.name}, now ${String(to + 1)} of ${String(boxes.length)}`);
  });
  return (
    <>
      <div className="practice-prog-top">
        {thin ? (
          <ListsRow progression={progression} />
        ) : (
          <>
            <PresetRow progression={progression} />
            <KeyRow progression={progression} />
            <AddRow progression={progression} drag={drag} />
            <NameRow progression={progression} here={sounding === null ? -1 : here} />
          </>
        )}
      </div>
      <Boxes thin={thin} progression={progression} sounding={sounding} here={here} after={after} drag={drag} />
      <DragMark drag={drag} />
      <BandRow />
      <PatternGrid low />
      {/* Always there, for its height is measured from the start. */}
      <div ref={room} className="practice-neck-room">
        {now === undefined || neckHigh === 0 ? null : (
          <ProgressionNeck progression={progression} now={now} next={coming ?? null} height={neckHigh} />
        )}
      </div>
    </>
  );
}

/** The twelve keys, major or minor, and the circle of fifths behind a button. */
function KeyRow({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { key: own } = progression;
  const { practice } = useCommands();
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
      <CircleSheet progression={progression} open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

/** The circle of fifths, with the chords and the keys that can be taken from it. */
function CircleSheet({ progression, open, onClose }: { readonly progression: StrumProgression; readonly open: boolean; readonly onClose: () => void }): ReactNode {
  const { key: own, circle, keyLabel } = progression;
  const { practice } = useCommands();
  const say = useSay();
  const add = useAdd();
  return (
    <Sheet open={open} onClose={onClose} title="Circle of fifths">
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
  );
}

/** The chords of the key, each added with one press or dragged to its place, and the way to any other chord. */
function AddRow({ progression, drag }: { readonly progression: StrumProgression; readonly drag: ChordDrag }): ReactNode {
  const add = useAdd();
  const [open, setOpen] = useState(false);
  return (
    <div className="practice-prog-row">
      <p className="practice-caption" aria-hidden="true">
        Press or drag
      </p>
      <ul className="practice-prog-chords" aria-label={`Chords of ${progression.keyLabel}, press to add`} data-part="palette">
        {progression.palette.map((c) => (
          <li key={c.name}>
            <Button aria-label={`Add ${c.name}, ${c.numeral}`} onPointerDown={(e) => drag.grab(e, { box: null, ...c })} onClick={() => add(c.name)}>
              <span className="practice-prog-numeral">{c.numeral}</span>
              <span className="practice-prog-name">{c.name}</span>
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

/** The progressions with a button of their own, in a major key and in a minor one. */
const COMMON = ["three-chord", "four-chord-pop", "fifties", "twelve-bar-blues"];
const COMMON_MINOR = ["three-chord", "minor-rock-loop", "andalusian", "twelve-bar-blues"];
/** With more bars than this only the different steps stand on the button. */
const MOST_STEPS = 8;

/** What a saved progression is called among them: this before its id. */
const SAVED = "saved:";

/** The progressions to choose from, those with a button of their own apart, and what choosing one does. */
function usePresets({ palette, presets, presetId, ownWaits, saved, savedId }: StrumProgression): { common: StrumProgression["presets"]; others: StrumProgression["presets"]; own: boolean; at: string; choose: (id: string) => void } {
  const { practice } = useCommands();
  const say = useSay();
  const home = palette[0]?.numeral ?? "I";
  const common = (home === home.toLowerCase() ? COMMON_MINOR : COMMON).flatMap((id) => presets.filter((p) => p.value === id));
  return {
    common,
    others: presets.filter((p) => !common.includes(p)),
    own: ownWaits || (savedId === null && presetId === "own"),
    at: savedId === null ? presetId : `${SAVED}${savedId}`,
    choose: (id) => {
      if (id === (savedId === null ? presetId : `${SAVED}${savedId}`)) return;
      const kept = saved.find((s) => `${SAVED}${s.id}` === id);
      if (kept !== undefined) {
        practice.openSavedProgression(kept.id);
        return;
      }
      const r = practice.setStrumProgression(id);
      say(r.ok ? `Now ${presets.find((p) => p.value === id)?.label ?? "your own progression"}` : r.message);
    },
  };
}

/** What the list of chords to add has besides the chords of the key. */
const OTHER = "other";
const CIRCLE = "circle";

/** Where the column is thin: the progression, its key and the chords to add as lists in one row, so that the music has the rest of the page. Its steps are on the boxes under it. */
function ListsRow({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { key: own, palette, saved, name, keyLabel, pinned } = progression;
  const { practice } = useCommands();
  const { common, others, own: hasOwn, at, choose } = usePresets(progression);
  const add = useAdd();
  const [open, setOpen] = useState<"other" | "circle" | null>(null);
  const keys = [...own.tonics].sort((a, b) => pitch(a.note) - pitch(b.note));
  const close = (): void => setOpen(null);
  return (
    <div className="practice-prog-row practice-prog-head practice-prog-lists">
      <h2 className="op-hidden" data-part="drill-name">
        {`${name} in ${keyLabel}${pinned === null ? "" : `, near the pinned ${pinned}`}`}
      </h2>
      <Select
        label="Progression"
        list
        options={[
          ...(hasOwn ? [{ value: "own", label: "Your own" }] : []),
          ...saved.map((s) => ({ value: `${SAVED}${s.id}`, label: safeText(s.title, 60), group: "Yours" })),
          ...common.map((p) => ({ value: p.value, label: p.label, group: "Common" })),
          ...others.map((p) => ({ value: p.value, label: p.label, group: "More" })),
        ]}
        value={at}
        onChange={choose}
      />
      <Select
        label="Key"
        list
        options={keys.map((t) => ({ value: t.label, label: t.label }))}
        value={keys.find((t) => sameNote(t.note, own.tonic))?.label ?? ""}
        onChange={(label) => {
          const to = keys.find((t) => t.label === label);
          if (to !== undefined) practice.setStrumKey(to.note, own.mode);
        }}
      />
      <Select<KeyMode> label="Mode" list data-part="mode" options={own.modes} value={own.mode} onChange={(mode) => practice.setStrumKey(own.tonic, mode)} />
      <Select
        label="Add a chord"
        list
        data-part="palette"
        options={[
          { value: NONE, label: "Choose" },
          ...palette.map((c) => ({ value: c.name, label: `${c.numeral}  ${c.name}`, group: `In ${keyLabel}` })),
          { value: OTHER, label: "Another chord", group: "More" },
          { value: CIRCLE, label: "Circle of fifths", group: "More" },
        ]}
        value={NONE}
        onChange={(chosen) => {
          if (chosen === OTHER || chosen === CIRCLE) setOpen(chosen);
          else if (chosen !== NONE) add(chosen);
        }}
      />
      <Keep progression={progression} />
      <Sheet open={open === OTHER} onClose={close} title="Another chord">
        <OtherChord progression={progression} onDone={close} />
      </Sheet>
      <CircleSheet progression={progression} open={open === CIRCLE} onClose={close} />
    </div>
  );
}

/** The common progressions by their steps, a press on one fills the boxes with it, and a menu with the others. The one on the page is marked in either. */
function PresetRow({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { saved } = progression;
  const { common, others, own, at, choose } = usePresets(progression);
  const among = !common.some((p) => p.value === at);
  return (
    <div className="practice-prog-row" data-part="presets">
      <p className="practice-caption" aria-hidden="true">
        Progression
      </p>
      <RadioChips label="Progression" className="practice-prog-keys practice-prog-common">
        {common.map((p) => (
          <Chip key={p.value} on={p.value === at} onClick={() => choose(p.value)}>
            <span className="practice-prog-numeral">{(p.steps.length > MOST_STEPS ? [...new Set(p.steps)] : p.steps).join(" ")}</span> <span>{p.name}</span>
          </Chip>
        ))}
      </RadioChips>
      <label className="practice-prog-presets" data-control={among ? "choice" : "command"} data-on={among ? "" : undefined}>
        <Tick />
        <select
          className="op-input op-select"
          aria-label="More progressions"
          value={among ? at : NONE}
          onChange={(e) => {
            if (e.target.value !== NONE) choose(e.target.value);
          }}
        >
          {among ? null : <option value={NONE}>More progressions</option>}
          {own ? <option value="own">Your own progression</option> : null}
          {saved.length === 0 ? null : (
            <optgroup label="Yours">
              {saved.map((s) => (
                <option key={s.id} value={`${SAVED}${s.id}`}>
                  {safeText(s.title, 60)}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="More">
            {others.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
    </div>
  );
}

/** The progression on the page, its steps first and large, the one that sounds marked; and what is done with all of the boxes. */
function NameRow({ progression, here }: { readonly progression: StrumProgression; readonly here: number }): ReactNode {
  const { name, keyLabel, pinned } = progression;
  const { practice } = useCommands();
  const say = useSay();
  const unpin = (): void => {
    // The button goes away with the focus on it: the pin of that chord has it then, and on touch, where that is only a mark, its box.
    const on = document.querySelector<HTMLElement>(".practice-box-pin[data-on]");
    (on instanceof HTMLButtonElement ? on : on?.closest(".practice-box")?.querySelector<HTMLElement>(".practice-box-play"))?.focus();
    practice.unpinProgressionShape();
    say(`Unpinned ${pinned ?? ""}`);
  };
  return (
    <div className="practice-prog-row practice-prog-head">
      <Steps progression={progression} here={here} />
      <h2 className="practice-prog-title" data-part="drill-name">
        {name}
      </h2>
      <p className="practice-prog-in">{pinned === null ? `in ${keyLabel}` : `in ${keyLabel}, near the pinned ${pinned}`}</p>
      {pinned === null ? null : <Button onClick={unpin}>Unpin</Button>}
      <Keep progression={progression} />
    </div>
  );
}

/** The steps of the progression, large, the one that sounds marked. */
function Steps({ progression: { boxes }, here }: { readonly progression: StrumProgression; readonly here: number }): ReactNode {
  if (boxes.length === 0) return null;
  return (
    <p className="practice-prog-steps" data-part="steps">
      {boxes.map((b, i) => (
        <span key={`${String(i)} ${b.numeral}`}>
          {i === 0 ? null : <span className="practice-prog-dash">-</span>}
          <span className="practice-prog-step" data-now={i === here ? "" : undefined}>
            {b.numeral}
          </span>
        </span>
      ))}
    </p>
  );
}

/** What is done with all of the boxes. */
function Keep({ progression }: { readonly progression: StrumProgression }): ReactNode {
  const { practice } = useCommands();
  if (progression.boxes.length === 0) return null;
  return (
    <div className="practice-prog-end practice-prog-row">
      <Button onClick={practice.clearProgression}>Clear</Button>
      <SaveHere />
    </div>
  );
}

/** Who plays along: the beat, and the drums, the bass and the guitar, each on or off with a level of its own. */
function BandRow(): ReactNode {
  const { beat, beats, parts } = usePractice((s) => s.strumming.band);
  const { practice } = useCommands();
  const say = useSay();
  /** Whether the list was opened with a pointer, which lets go of the focus when it has chosen: Space starts and stops again. */
  const pointed = useRef(false);
  return (
    <div className="practice-prog-row practice-band" role="group" aria-label="Band" data-part="band">
      <p className="practice-caption" aria-hidden="true">
        Band
      </p>
      <label className="practice-band-beat" data-control="field">
        <span>Beat:</span>
        <select
          className="op-input op-select"
          value={beat}
          onPointerDown={() => {
            pointed.current = true;
          }}
          onKeyDown={() => {
            pointed.current = false;
          }}
          onChange={(e) => {
            const r = practice.setBeat(e.target.value);
            if (!r.ok) say(r.message);
            if (pointed.current) e.currentTarget.blur();
          }}
        >
          {beats.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label}
            </option>
          ))}
        </select>
      </label>
      {parts.map(({ part, label, on, level }) => (
        <div key={part} className="practice-band-part" data-off={on ? undefined : ""}>
          <ChoiceButton pressed={on} onClick={() => practice.setBandPart(part, { on: !on })}>
            {label}
          </ChoiceButton>
          <input
            className="op-range"
            data-control="field"
            type="range"
            min={0}
            max={100}
            step={BAND_STEP}
            value={level}
            aria-label={`${label} level`}
            aria-valuetext={`${String(level)}%${on ? "" : ", off"}`}
            // A level that is moved is one to be heard.
            onChange={(e) => practice.setBandPart(part, { on: true, level: Number(e.target.value) })}
            // A pointer lets go of the focus, so that Space starts and stops again; the keyboard keeps it.
            onPointerUp={(e) => e.currentTarget.blur()}
            onPointerCancel={(e) => e.currentTarget.blur()}
          />
        </div>
      ))}
    </div>
  );
}

/** The dots that say a box can be dragged. All of the box can. */
function Grip(): ReactNode {
  return (
    <svg className="practice-box-grip" viewBox="0 0 8 14" aria-hidden="true">
      {[2, 7, 12].flatMap((y) => [2, 6].map((x) => <circle key={`${String(x)} ${String(y)}`} cx={x} cy={y} r="1.4" />))}
    </svg>
  );
}

/** How long a box that was just added stands out, in milliseconds. */
const ADDED_MS = 1400;

/** The box that was added last to the player's own (`own`), for as long as it stands out: found by the boxes there were before it, whoever added it. */
function useAdded(boxes: readonly ProgressionBox[], own: boolean): number | null {
  const [added, setAdded] = useState<{ at: number } | null>(null);
  const [was, setWas] = useState(boxes);
  if (was !== boxes) {
    setWas(boxes);
    if (own && boxes.length === was.length + 1) {
      const first = boxes.findIndex((b, i) => b.name !== was[i]?.name);
      const one = boxes.every((b, i) => i === first || b.name === was[i > first ? i - 1 : i]?.name);
      setAdded(one ? { at: first } : null);
    } else if (boxes.length !== was.length) setAdded(null);
  }
  useEffect(() => {
    if (added === null) return;
    const timer = window.setTimeout(() => setAdded(null), ADDED_MS);
    return () => window.clearTimeout(timer);
  }, [added]);
  return added?.at ?? null;
}

/** A box for each chord, with how many bars it lasts under it, and after the last of the player's own a place for the next one. */
function Boxes({ thin, progression, sounding, here, after, drag }: { readonly thin: boolean; readonly progression: StrumProgression; readonly sounding: number | null; readonly here: number; readonly after: number; readonly drag: ChordDrag }): ReactNode {
  const { practice } = useCommands();
  const say = useSay();
  const sayDone = useSayDone();
  const pin = usePin();
  const { boxes, startAt } = progression;
  const { lane } = drag;
  const touch = useDensity() === "touch";
  const added = useAdded(boxes, progression.presetId === "own");
  const drop = dropMark(boxes.length, drag.now);
  const running = usePractice((s) => s.playing !== null);
  /** The box whose sheet is open. */
  const [editing, setEditing] = useState<number | null>(null);
  /** The box that takes the focus when one before it has gone. */
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    const want = focus.current;
    if (want === null) return;
    focus.current = null;
    // While it plays there is nothing in sight to take a box out with.
    const left = lane.current?.querySelectorAll<HTMLElement>(running ? ".practice-box-play" : touch ? ".practice-box-edit" : ".practice-box-remove");
    (left?.[Math.min(want, left.length - 1)] ?? document.querySelector<HTMLElement>('[data-part="palette"] button, select[data-part="palette"]'))?.focus();
  }, [boxes, lane, touch, running]);
  /** The box whose sheet was open. One that was moved there is drawn anew, and the button that opened the sheet is gone: the focus goes to the one it has now. */
  const edits = useRef<number | null>(null);
  useEffect(() => {
    const was = edits.current;
    edits.current = editing;
    if (editing !== null || was === null || (document.activeElement !== null && document.activeElement !== document.body)) return;
    lane.current?.querySelectorAll<HTMLElement>(running ? ".practice-box-play" : ".practice-box-edit")[was]?.focus();
  }, [editing, lane, running]);
  // A box that comes out of sight is brought into it.
  useEffect(() => {
    if (added !== null) lane.current?.querySelectorAll(".practice-box")[added]?.scrollIntoView({ block: "nearest" });
  }, [added, lane]);
  const remove = (i: number): void => {
    focus.current = i;
    say(`Removed ${boxes[i]?.name ?? ""}`);
    practice.removeProgressionChord(i);
  };
  const last = (i: number, bars: number): void => {
    const r = practice.setProgressionBars(i, bars);
    sayDone(r, `${boxes[i]?.name ?? ""}, ${barsWords(bars)}`);
  };
  const edited = editing === null ? undefined : boxes[editing];
  const edit = (i: number, name: string): ReactNode => (
    <button type="button" className="practice-box-edit" aria-haspopup="dialog" aria-label={`Edit ${name}, box ${String(i + 1)}`} onClick={() => setEditing(i)}>
      Edit
    </button>
  );
  return (
    <>
      <ol ref={lane} className="practice-chart" aria-label="Chords of the progression" data-part="chords" data-running={running ? "" : undefined}>
        {boxes.map((box, i) => {
          const place = sounding === null ? (i === here && startAt > 0 ? "start" : undefined) : i === here ? "now" : i === after ? "next" : undefined;
          return (
            <li
              key={`${String(i)} ${box.name}`}
              className="practice-box"
              data-at={place}
              data-dragged={drag.now?.chord.box === i ? "" : undefined}
              data-drop={drop?.at === i ? drop.side : undefined}
              data-added={added === i ? "" : undefined}
              aria-current={place === "now" ? "step" : undefined}
            >
              <button
                type="button"
                className="practice-box-play"
                aria-label={`Play from bar ${String(box.from + 1)}, ${box.name}, ${barsWords(box.bars)}`}
                onPointerDown={(e) => drag.grab(e, { box: i, name: box.name, numeral: box.numeral })}
                onClick={() => practice.startProgressionAt(box.from)}
              />
              <p className="practice-box-head" data-long={box.numeral.length + box.name.length > 7 ? "" : undefined}>
                <span className="practice-prog-numeral" data-part="numeral">
                  {box.numeral}
                </span>
                <span className="practice-prog-name" data-part="name">
                  {box.name}
                </span>
                {box.triad === null || box.triad === box.name ? null : (
                  <span className="practice-prog-triad" data-part="triad">{`as ${box.triad}`}</span>
                )}
                {place === undefined ? null : (
                  <span className="practice-box-tag" data-part="at">
                    {place === "now" ? "Now" : place === "next" ? "Next" : "Start"}
                  </span>
                )}
              </p>
              {/* A finger has one large button in the corner: a box is taken out where it is edited. */}
              {touch ? (
                edit(i, box.name)
              ) : (
                <button type="button" className="practice-box-remove" aria-label={`Remove ${box.name}, box ${String(i + 1)}`} onClick={() => remove(i)}>
                  <span aria-hidden="true">{"\u2715"}</span>
                </button>
              )}
              {/* A finger has no room for one on every box: there it is in the sheet of Edit, and the box that is pinned has the mark. */}
              {box.diagram === null ? null : touch ? (
                box.pinned ? (
                  <span className="practice-box-pin" data-on="" data-part="pinned">
                    <Glyph name="pin" />
                    <span className="op-hidden">Pinned</span>
                  </span>
                ) : null
              ) : (
                <button type="button" className="practice-box-pin" aria-pressed={box.pinned} data-on={box.pinned ? "" : undefined} aria-label={`Pin ${box.name}, box ${String(i + 1)}`} title={box.pinned ? "Unpin this shape" : "Pin this shape: the other chords come near it"} onClick={() => pin(box, i)}>
                  <Glyph name="pin" />
                </button>
              )}
              {box.diagram === null ? (
                <p className="practice-box-none">{`${box.name} cannot be played in this tuning.`}</p>
              ) : (
                <div className="practice-box-shape">
                  <ChordDiagram vm={box.diagram} bare nameBeside />
                </div>
              )}
              <Grip />
              <div className="practice-box-foot">
                <button type="button" className="practice-box-bar" aria-label={`Take a bar from ${box.name}, box ${String(i + 1)}`} {...inertWhen(box.bars <= 1, () => last(i, box.bars - 1))}>
                  <span aria-hidden="true">{"\u2212"}</span>
                </button>
                <span className="practice-box-lasts">
                  {barsWords(box.bars)}
                  <span className="practice-box-bars" data-part="bars" aria-hidden="true">
                    {Array.from({ length: box.bars }, (_, bar) => (
                      <span key={bar} data-done={place === "now" && sounding !== null && box.from + bar <= sounding ? "" : undefined} />
                    ))}
                  </span>
                </span>
                <button type="button" className="practice-box-bar" aria-label={`Add a bar to ${box.name}, box ${String(i + 1)}`} {...inertWhen(box.bars >= MAX_BARS, () => last(i, box.bars + 1))}>
                  <span aria-hidden="true">+</span>
                </button>
                {touch ? null : edit(i, box.name)}
              </div>
            </li>
          );
        })}
        {boxes.length === 0 ? (
          <li className="practice-box-first" data-part="first-box" data-drop={typeof drag.now?.gap === "number" ? "" : undefined}>
            <span aria-hidden="true">{"\u2191"}</span>
            <strong>{thin ? "Add a chord above to start" : "Press a chord above to start"}</strong>
            or pick a progression
          </li>
        ) : progression.presetId === "own" && !thin ? (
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

/** What is set for one chord: how long it lasts, its shape, its place among the others. And the scales that fit it. */
function EditBox({ box, index, boxes, onMoved, onRemove }: { readonly box: ProgressionBox; readonly index: number; readonly boxes: readonly ProgressionBox[]; readonly onMoved: (to: number) => void; readonly onRemove: () => void }): ReactNode {
  const { practice } = useCommands();
  const capo = useShell((s) => s.instrument.capo);
  const say = useSay();
  const sayDone = useSayDone();
  const pin = usePin();
  const move = (by: -1 | 1): void => {
    const to = index + by;
    if (to < 0 || to >= boxes.length) return;
    practice.moveProgressionChord(index, to);
    say(`${box.name}, now ${String(to + 1)} of ${String(boxes.length)}`);
    onMoved(to);
  };
  return (
    <div className="practice-prog-edit" data-part="edit-box">
      {box.diagram === null ? null : <ChordDiagram vm={box.diagram} size="large" bare placed capo={capo} />}
      {box.diagram === null ? null : (
        <div className="practice-prog-row">
          <ChoiceButton pressed={box.pinned} onClick={() => pin(box, index)}>
            Pin this shape
          </ChoiceButton>
          {box.shape === null ? null : (
            <>
              <Button onClick={() => practice.nextProgressionShape(index)}>Next shape</Button>
              <span data-part="shape">{`Shape ${String(box.shape.at)} of ${String(box.shape.of)}`}</span>
            </>
          )}
        </div>
      )}
      <Stepper
        label="How long it lasts"
        value={box.bars}
        min={1}
        max={Math.max(MAX_BARS, box.bars)}
        step={1}
        format={barsWords}
        onChange={(bars) => sayDone(practice.setProgressionBars(index, bars), `${box.name}, ${barsWords(bars)}`)}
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
