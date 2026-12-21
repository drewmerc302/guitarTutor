import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import type { KeyMode } from "@gt/contracts";
import { Button, Select, Stepper, TextField } from "../../design";
import { useCommands, useLibrary, useShell } from "../../session";
import { safeText } from "../../design/text";
import { ChordLane } from "./ChordLane";
import { pick, useFocusSoon } from "./focus";

export interface ProgressionBuilderProps {
  /** Back to the list. */
  onBack(): void;
  /** The progression was saved as the item `id`. Without it, a save goes back to the list. */
  onSaved?(id: string | undefined): void;
}

/** What the next change of the chords is the result of, for the line that says so. */
type Intent = { kind: "added" } | { kind: "preset"; label: string };

/** The modes of the context bar are named for their scales; a guitarist says major and minor first. */
const MODE_WORDS: Partial<Record<KeyMode, string>> = { ionian: "Major (Ionian)", aeolian: "Minor (Aeolian)" };

const PRESET_NONE = "";
const NAME_CHARS = 60;
const tempoWords = (bpm: number): string => `${String(bpm)} bpm`;
const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** Key and mode, the chords of the key, presets, and the lane of chords with their voicings. */
export function ProgressionBuilder({ onBack, onSaved }: ProgressionBuilderProps): ReactNode {
  const { state, commands } = useLibrary();
  const context = useShell((s) => s.context);
  const { setKey } = useCommands().shell;
  const { progression: p } = state;
  const [typed, setTyped] = useState("");
  const [name, setName] = useState("");
  const [said, setSaid] = useState({ n: 0, text: "" });
  const say = useCallback((text: string): void => setSaid((s) => ({ n: s.n + 1, text })), []);
  const [confirming, setConfirming] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const focusSoon = useFocusSoon(box);
  const intent = useRef<Intent | null>(null);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // The reasons a button does nothing, in words next to it, and tied to it.
  const [laneWhy, needWhy, savingWhy, failWhy] = [useId(), useId(), useId(), useId()];

  const empty = p.chords.length === 0;
  const bars = p.chords.reduce((sum, c) => sum + c.bars, 0);
  const keyLabel = safeText(p.vm.keyLabel, 40);
  const tonicLabel = context.tonics.find((t) => t.note.letter === context.tonic.letter && t.note.accidental === context.tonic.accidental)?.label ?? "";

  // What a change of the chords came from, said once it has happened, with what the chords are then.
  useEffect(() => {
    const was = intent.current;
    if (was === null) return;
    intent.current = null;
    const last = p.chords[p.chords.length - 1];
    const count = plural(p.chords.length, "chord");
    if (was.kind === "added") {
      if (last !== undefined) say(`Added ${safeText(last.name, 40)}. ${count}.`);
    } else say(`${was.label}: ${count}.`);
  }, [p.chords, say]);

  const addNamed = (text: string): boolean => {
    const r = commands.addChord(text);
    if (r.ok) intent.current = { kind: "added" };
    return r.ok;
  };
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const text = typed.trim();
    if (text === "") return;
    if (addNamed(text)) setTyped("");
  };
  const clearAll = (): void => {
    p.chords.forEach((c) => commands.removeChord(c.id));
    setConfirming(false);
    say("Cleared all chords.");
    focusSoon((root) => pick(root, ".lib-palette-list button"));
  };
  const keep = (): void => {
    setConfirming(false);
    focusSoon((root) => pick(root, "[data-clear]"));
  };
  const askClear = (): void => {
    setConfirming(true);
    focusSoon((root) => pick(root, "[data-keep]"));
  };
  const escape = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    e.stopPropagation();
    keep();
  };
  const save = (): void => {
    if (empty || saving) return;
    setSaving(true);
    setFailure(null);
    void commands.saveProgression(name.trim() === "" ? undefined : name).then((r) => {
      setSaving(false);
      if (!r.ok) setFailure(r.message);
      else if (onSaved === undefined) onBack();
      else onSaved(r.id);
    });
  };

  return (
    <div ref={box} className="lib-builder">
      <div className="lib-builder-head">
        <h1 tabIndex={-1} className="op-heading op-heading-36 op-heading-ruled">
          Progression builder
        </h1>
        <Button onClick={onBack}>Back to the Library</Button>
      </div>

      <div className="lib-key">
        <Select
          label="Key"
          value={tonicLabel}
          options={context.tonics.map((t) => ({ value: t.label, label: t.label }))}
          onChange={(label) => {
            const found = context.tonics.find((t) => t.label === label);
            if (found !== undefined) setKey(found.note, context.mode);
          }}
        />
        <Select
          label="Mode"
          value={context.mode}
          options={context.modes.map((m) => ({ value: m.value, label: MODE_WORDS[m.value] ?? m.label }))}
          onChange={(mode) => setKey(context.tonic, mode)}
        />
        <Select
          label="Start from a preset"
          value={PRESET_NONE}
          options={[{ value: PRESET_NONE, label: "Choose a preset" }, ...p.presets]}
          onChange={(id) => {
            if (id === PRESET_NONE) return;
            const label = p.presets.find((o) => o.value === id)?.label ?? "";
            const r = commands.applyPreset(id);
            if (r.ok) intent.current = { kind: "preset", label };
            else say(r.message);
          }}
        />
      </div>

      <div className="lib-palette">
        <div className="lib-palette-main">
        <h2 className="lib-sub">Chords of this key</h2>
        <ul className="lib-palette-list" aria-label="Chords of this key">
          {p.palette.map((c) => (
            <li key={c.name}>
              <Button aria-label={`${c.name} ${c.numeral}, add to the progression`} onClick={() => !addNamed(c.name) && say("That chord could not be added.")}>
                <span className="lib-chip-name">{c.name}</span> <span className="lib-chip-numeral">{c.numeral}</span>
              </Button>
            </li>
          ))}
        </ul>
        </div>
        <form className="lib-typed" onSubmit={add}>
          <TextField label="Add another chord" placeholder="Am7" value={typed} onChange={setTyped} maxLength={20} autoComplete="off" spellCheck={false} error={p.error ?? undefined} />
          <Button type="submit">Add</Button>
        </form>
      </div>

      <section className="lib-lane-section" aria-label="The progression">
        <div className="lib-summary-row">
          <h2 tabIndex={-1} data-lane-heading="" className="lib-sub">
            {empty ? keyLabel : `${keyLabel}, ${plural(bars, "bar")}, ${plural(p.chords.length, "chord")}`}
          </h2>
          {confirming && !empty ? (
            <div role="group" aria-label={`Clear all ${plural(p.chords.length, "chord")}?`} className="lib-confirm">
              <span className="lib-confirm-ask">{`Clear all ${plural(p.chords.length, "chord")}?`}</span>
              <Button data-keep="" onKeyDown={escape} onClick={keep}>
                No, keep them
              </Button>
              <Button onKeyDown={escape} onClick={clearAll}>
                {`Yes, clear all ${plural(p.chords.length, "chord")}`}
              </Button>
            </div>
          ) : (
            <Button data-clear="" aria-disabled={empty ? true : undefined} aria-describedby={empty ? laneWhy : undefined} onClick={() => !empty && askClear()}>
              Clear all chords
            </Button>
          )}
        </div>
        {empty ? (
          <p id={laneWhy} className="lib-line">
            No chords yet. Choose a chord above, or start from a preset.
          </p>
        ) : (
          <ChordLane chords={p.chords} commands={commands} say={say} onEmptied={() => focusSoon((root) => pick(root, "[data-lane-heading]"))} />
        )}
        <div role="status" className="op-hidden">
          <span key={said.n}>{said.text}</span>
        </div>
      </section>

      <section className="lib-finish" aria-label="Play and save">
        <Stepper label="Tempo" value={p.tempo} min={20} max={400} step={5} format={tempoWords} onChange={commands.setProgressionTempo} />
        <Select label="Strumming pattern" value={p.patternId} options={p.patterns} onChange={(id) => commands.setProgressionPattern(id)} />
        <TextField label="Name" value={name} onChange={setName} maxLength={NAME_CHARS} autoComplete="off" hint="Leave empty to name it from its chords." />
        <div className="lib-buttons">
          <Button kind="solid" large aria-disabled={empty ? true : undefined} aria-describedby={empty ? needWhy : undefined} onClick={() => !empty && commands.openInPlayer()}>
            Open in player
          </Button>
          <Button aria-disabled={empty || saving ? true : undefined} aria-describedby={saving ? savingWhy : empty ? needWhy : failure === null ? undefined : failWhy} onClick={save}>
            Save
          </Button>
        </div>
        {empty ? (
          <p id={needWhy} className="lib-line lib-reason">
            Add a chord to play or save the progression.
          </p>
        ) : null}
        {saving ? (
          <p id={savingWhy} className="lib-line lib-reason">
            Saving the progression. One moment.
          </p>
        ) : null}
        {failure === null || saving ? null : (
          <p id={failWhy} role="alert" className="lib-line lib-reason">
            {failure}
          </p>
        )}
      </section>
    </div>
  );
}
