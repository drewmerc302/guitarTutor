import { useState, type FormEvent, type ReactNode } from "react";
import type { KeyMode } from "@gt/contracts";
import { Button, Heading, Select, Stepper, TextField } from "../../design";
import { useCommands, useLibrary, useShell } from "../../session";
import { ChordLane } from "./ChordLane";
import { safeText } from "./text";

export interface ProgressionBuilderProps {
  /** Back to the list. */
  onBack(): void;
}

/** The modes of the context bar are named for their scales; a guitarist says major and minor first. */
const MODE_WORDS: Partial<Record<KeyMode, string>> = { ionian: "Major (Ionian)", aeolian: "Minor (Aeolian)" };

const PRESET_NONE = "";
const NAME_CHARS = 60;
const tempoWords = (bpm: number): string => `${String(bpm)} bpm`;
const plural = (n: number, noun: string): string => `${String(n)} ${noun}${n === 1 ? "" : "s"}`;

/** Key and mode, the chords of the key, presets, and the lane of chords with their voicings. */
export function ProgressionBuilder({ onBack }: ProgressionBuilderProps): ReactNode {
  const { state, commands } = useLibrary();
  const context = useShell((s) => s.context);
  const { setKey } = useCommands().shell;
  const { progression: p } = state;
  const [typed, setTyped] = useState("");
  const [name, setName] = useState("");
  const [said, setSaid] = useState("");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const empty = p.chords.length === 0;
  const bars = p.chords.reduce((sum, c) => sum + c.bars, 0);
  const keyLabel = safeText(p.vm.keyLabel, 40);
  const tonicLabel = context.tonics.find((t) => t.note.letter === context.tonic.letter && t.note.accidental === context.tonic.accidental)?.label ?? "";

  const add = (e: FormEvent): void => {
    e.preventDefault();
    const text = typed.trim();
    if (text === "") return;
    if (commands.addChord(text).ok) setTyped("");
  };
  const save = (): void => {
    setSaving(true);
    setFailure(null);
    void commands.saveProgression(name.trim() === "" ? undefined : name).then((r) => {
      setSaving(false);
      if (r.ok) onBack();
      else setFailure(r.message);
    });
  };

  return (
    <>
      <div className="lib-builder-head">
        <Heading level={1} ruled>
          Progression builder
        </Heading>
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
            if (id !== PRESET_NONE) commands.applyPreset(id);
          }}
        />
      </div>

      <div className="lib-palette">
        <div className="lib-palette-main">
        <h2 className="lib-sub">Chords of this key</h2>
        <ul className="lib-palette-list" aria-label="Chords of this key">
          {p.palette.map((c) => (
            <li key={c.name}>
              <Button aria-label={`Add ${c.name}, ${c.numeral}`} onClick={() => commands.addChord(c.name)}>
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
          <h2 className="lib-sub">{empty ? keyLabel : `${keyLabel}, ${plural(bars, "bar")}, ${plural(p.chords.length, "chord")}`}</h2>
          <Button onClick={() => p.chords.forEach((c) => commands.removeChord(c.id))} disabled={empty}>
            Clear
          </Button>
        </div>
        {empty ? <p className="lib-line">No chords yet. Choose a chord above, or start from a preset.</p> : <ChordLane chords={p.chords} commands={commands} onMoved={setSaid} />}
        <div role="status" className="op-hidden">
          {said}
        </div>
      </section>

      <section className="lib-finish" aria-label="Play and save">
        <Stepper label="Tempo" value={p.tempo} min={20} max={400} step={5} format={tempoWords} onChange={commands.setProgressionTempo} />
        <Select label="Strumming pattern" value={p.patternId} options={p.patterns} onChange={(id) => commands.setProgressionPattern(id)} />
        <TextField label="Name" value={name} onChange={setName} maxLength={NAME_CHARS} autoComplete="off" hint="Leave empty to name it from its chords." error={failure ?? undefined} />
        <div className="lib-buttons">
          <Button kind="solid" large disabled={empty} onClick={() => commands.openInPlayer()}>
            Open in player
          </Button>
          <Button disabled={empty || saving} onClick={save}>
            Save
          </Button>
        </div>
      </section>
    </>
  );
}
