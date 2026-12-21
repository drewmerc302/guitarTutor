/** The progression builder of the Library. */

import type { ChordSymbol, Key } from "@gt/contracts";
import { PROGRESSION_PRESETS, SCALES, harmonise, resolvePreset, scalesForChord } from "@gt/theory";
import { chordDiagramVM, progressionVM } from "@gt/viewmodels";
import { OK, refuse, type Core } from "./core";
import { DEFAULT_TEMPO } from "./defaults";
import { PRESETS, progressionPiece, voiceChords, type VoicedChord } from "./make";
import { chordOf, chordText, noteText } from "./music";
import type { Loaded } from "./play";
import { createMemo } from "./store";
import type { MadeItem, ProgressionRecipe } from "./storage/types";
import type { LibraryCommands, LibraryState, Outcome } from "./types";

const MAX_BARS = 16;
const MAX_CHORDS = 64;
const BEATS = 4;
/** Scale suggestions per chord. */
const MAX_SCALES = 4;
const TITLE_CHORDS = 6;

/** The strumming patterns in 4/4: the builder counts in bars of four. */
const PATTERNS = PRESETS.filter((p) => p.meter[0] === 4 && p.meter[1] === 4);

type BuilderCommand =
  | "addChord" | "removeChord" | "setBars" | "reorder" | "cycleVoicing" | "lockVoicing" | "applyPreset"
  | "setProgressionTempo" | "setProgressionPattern" | "saveProgression" | "openInPlayer";

interface Slot {
  id: string;
  chord: ChordSymbol;
  bars: number;
  /** The fixed voicing, `null` to let it be chosen. */
  voicing: number | null;
}

export interface ProgressionBuilder {
  state(): LibraryState["progression"];
  commands: Pick<LibraryCommands, BuilderCommand>;
}

/** Scales that fit a chord in a key, best first. */
function scalesOf(chord: ChordSymbol, key: Key): string[] {
  const names = scalesForChord(chord, key).flatMap((c) => (c.source.kind === "arpeggio" ? [] : [`${noteText(c.root)} ${SCALES[c.source.scale].name}`]));
  return [...new Set(names)].slice(0, MAX_SCALES);
}

export function createProgression(
  core: Core,
  deps: { onChange(): void; play(loaded: Loaded): void; add(item: MadeItem): Promise<void> },
): ProgressionBuilder {
  const memo = createMemo();
  let slots: readonly Slot[] = [];
  let patternId = PATTERNS[0]?.id ?? "";
  let tempo = DEFAULT_TEMPO;
  let error: string | null = null;

  const voiced = (): readonly VoicedChord[] => memo("voiced", [slots, core.instrument()], () => voiceChords(core.instrument(), slots));

  function change(next: readonly Slot[]): void {
    slots = next;
    error = null;
    deps.onChange();
  }

  function refused(reason: string, message: string): Extract<Outcome, { ok: false }> {
    error = message;
    deps.onChange();
    return refuse(reason, message);
  }

  const edit = (id: string, patch: (slot: Slot, index: number) => Slot): void => {
    if (slots.some((s) => s.id === id)) change(slots.map((s, i) => (s.id === id ? patch(s, i) : s)));
  };

  const title = (): string => {
    const names = slots.map((s) => chordText(s.chord));
    return names.length <= TITLE_CHORDS ? names.join(" ") : `${names.slice(0, TITLE_CHORDS).join(" ")} and more`;
  };

  function recipe(): ProgressionRecipe {
    const { tuning, capo } = core.instrument();
    const picks = voiced();
    return {
      kind: "progression",
      key: core.key(),
      // The voicing on screen is the one that is kept, fixed by the player or not.
      chords: slots.map((s, i) => ({ name: chordText(s.chord), bars: s.bars, voicing: Math.max(0, picks[i]?.pick ?? 0) })),
      patternId,
      bpm: tempo,
      tuning,
      capo,
    };
  }

  const commands: ProgressionBuilder["commands"] = {
    addChord(name) {
      const chord = chordOf(name);
      if (chord === undefined) return refused("unknown-chord", `"${name.slice(0, 20)}" is not a chord the app knows. Write it like Am7.`);
      if (slots.length >= MAX_CHORDS) return refused("too-many-chords", `A progression has at most ${String(MAX_CHORDS)} chords.`);
      change([...slots, { id: core.deps.newId(), chord, bars: 1, voicing: null }]);
      return OK;
    },
    removeChord: (id) => change(slots.filter((s) => s.id !== id)),
    setBars(id, bars) {
      if (Number.isFinite(bars)) edit(id, (s) => ({ ...s, bars: Math.min(MAX_BARS, Math.max(1, Math.round(bars))) }));
    },
    reorder(id, to) {
      const slot = slots.find((s) => s.id === id);
      if (slot === undefined || !Number.isFinite(to)) return;
      const rest = slots.filter((s) => s !== slot);
      const at = Math.min(rest.length, Math.max(0, Math.round(to)));
      change([...rest.slice(0, at), slot, ...rest.slice(at)]);
    },
    cycleVoicing(id) {
      const picks = voiced();
      edit(id, (s, i) => {
        const v = picks[i];
        return v === undefined || v.pick < 0 ? s : { ...s, voicing: (v.pick + 1) % v.options.length };
      });
    },
    lockVoicing(id, locked) {
      const picks = voiced();
      edit(id, (s, i) => ({ ...s, voicing: locked && (picks[i]?.pick ?? -1) >= 0 ? (picks[i]?.pick ?? null) : null }));
    },
    applyPreset(id) {
      const preset = PROGRESSION_PRESETS.find((p) => p.id === id);
      const chords = preset === undefined ? undefined : resolvePreset(preset, core.key());
      if (chords?.ok !== true) return refused("preset-does-not-fit", "This progression does not exist in this key.");
      change(chords.value.map((chord, i) => ({ id: core.deps.newId(), chord, bars: preset?.bars?.[i] ?? 1, voicing: null })));
      return OK;
    },
    setProgressionTempo(bpm) {
      if (!Number.isFinite(bpm)) return;
      tempo = Math.min(400, Math.max(20, Math.round(bpm)));
      deps.onChange();
    },
    setProgressionPattern(id) {
      if (!PATTERNS.some((p) => p.id === id)) return refused("no-such-pattern", "That strumming pattern does not exist.");
      patternId = id;
      change(slots);
      return OK;
    },
    async saveProgression(name) {
      const r = recipe();
      const made = progressionPiece(r, title());
      if (!made.ok) return refused(made.reason, made.message);
      const item: MadeItem = { kind: "progression", id: core.deps.newId(), title: name?.trim() || title(), addedOn: core.today(), recipe: r };
      await deps.add(item);
      core.showToast(`Saved ${item.title}`);
      return { ok: true, id: item.id };
    },
    openInPlayer() {
      const made = progressionPiece(recipe(), title());
      if (!made.ok) return refused(made.reason, made.message);
      deps.play({ itemId: null, kind: "progression", title: title(), artist: null, piece: made.value, song: null });
      return OK;
    },
  };

  return {
    commands,
    state() {
      const key = core.key();
      const picks = voiced();
      return memo("state", [slots, picks, key, patternId, tempo, error], () => ({
        vm: progressionVM(key, slots.map((s) => ({ chord: s.chord, beats: s.bars * BEATS })), null),
        chords: slots.map((s, i) => {
          const v = picks[i];
          const voicing = v?.options[v.pick];
          return {
            id: s.id,
            name: chordText(s.chord),
            numeral: progressionVM(key, [{ chord: s.chord, beats: BEATS }], null).chords[0]?.numeral ?? "",
            bars: s.bars,
            diagram: v === undefined || voicing === undefined ? null : chordDiagramVM(s.chord, voicing, v.pick + 1, v.options.length),
            locked: s.voicing !== null,
            scales: scalesOf(s.chord, key),
          };
        }),
        palette: memo("palette", [key], () =>
          harmonise(key.tonic, key.mode, "triad").flatMap((h) => (h.chord === null ? [] : [{ name: chordText(h.chord), numeral: h.numeral.text }])),
        ),
        presets: memo("presets", [key], () => PROGRESSION_PRESETS.filter((p) => resolvePreset(p, key).ok).map((p) => ({ value: p.id, label: p.name }))),
        patterns: memo("patterns", [], () => PATTERNS.map((p) => ({ value: p.id, label: p.name }))),
        patternId,
        tempo,
        error,
      }));
    },
  };
}
