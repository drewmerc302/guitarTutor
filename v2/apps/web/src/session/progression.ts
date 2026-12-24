/** The progression builder of the Library. */

import type { ChordSymbol, Key, ProgressionPreset } from "@gt/contracts";
import { PROGRESSION_PRESETS, SCALES, harmonise, pc, resolvePreset, scalesForChord } from "@gt/theory";
import { chordDiagramVM, progressionVM } from "@gt/viewmodels";
import { OK, refuse, type Core } from "./core";
import { DEFAULT_TEMPO } from "./defaults";
import { FIRST_KEY, keyChoice, readJson, readKey } from "./keys";
import { PRESETS, progressionPiece, progressionRecipe, voiceChords, type VoicedChord } from "./make";
import { TONICS, chordOf, chordText, noteText } from "./music";
import type { Loaded } from "./play";
import { createMemo } from "./store";
import type { MadeItem, ProgressionRecipe } from "./storage/types";
import type { CircleWedge, LibraryCommands, LibraryState, Outcome } from "./types";

const MAX_BARS = 16;
const MAX_CHORDS = 64;
const BEATS = 4;
/** Scale suggestions per chord. */
const MAX_SCALES = 4;
const TITLE_CHORDS = 6;

/**
 * A preset's name with the steps in its brackets written as the key has them (UX-12h): "Three-chord rock (i, iv, v)"
 * in a minor key, "(I, IV, V)" in a major one. A name with no steps in brackets stays as it is.
 */
export function presetLabel(preset: ProgressionPreset, key: Key): string {
  const named = /^(.*?) \(([^)]*)\)$/.exec(preset.name);
  const resolved = named === null ? undefined : resolvePreset(preset, key);
  if (named === null || resolved === undefined || !resolved.ok) return preset.name;
  const steps = progressionVM(key, resolved.value.map((chord) => ({ chord, beats: BEATS })), null).chords.map((c) => c.numeral);
  return `${named[1] ?? preset.name} (${steps.join(", ")})`;
}

/** The diminished chord on the seventh note of each major round the circle, as it is usually written. */
const SEVENTHS = ["B", "F#", "C#", "G#", "D#", "A#", "F", "C", "G", "D", "A", "E"] as const;

const RINGS = [
  { ring: "major", quality: "maj", word: "major", suffix: "", up: 0 },
  { ring: "minor", quality: "m", word: "minor", suffix: "m", up: 9 },
  { ring: "dim", quality: "dim", word: "diminished", suffix: "°", up: 11 },
] as const;

/**
 * The circle of fifths for a key: 36 places, matched to the chords of the key by pitch and quality, so a mode whose
 * chords are not all on the circle (an augmented one) still lights the ones that are. A chord of the key is written as
 * its chip writes it; every other major and minor as the Key list writes the key it moves to.
 */
export function circleOf(key: Key): CircleWedge[] {
  const chords = harmonise(key.tonic, key.mode, "triad").flatMap((h) => (h.chord === null ? [] : [{ chord: h.chord, numeral: h.numeral.text }]));
  // The twelve tonics of the list go round the circle from C.
  const listed = new Map(TONICS.map((t) => [pc(t.note), t]));
  return RINGS.flatMap(({ ring, quality, word, suffix, up }) =>
    TONICS.map((major, at): CircleWedge => {
      const pitch = (pc(major.note) + up) % 12;
      const found = chords.find((c) => c.chord.quality === quality && pc(c.chord.root) === pitch);
      const usual = listed.get(pitch as ReturnType<typeof pc>);
      const root = found !== undefined ? noteText(found.chord.root) : ring === "dim" ? (SEVENTHS[at] ?? "") : (usual?.label ?? "");
      return {
        ring,
        at,
        text: `${root}${suffix}`,
        words: `${root} ${word}`,
        chord: found === undefined ? null : { name: chordText(found.chord), numeral: found.numeral },
        home: found !== undefined && pitch === pc(key.tonic),
        moveTo: found !== undefined || ring === "dim" || usual === undefined ? null : { tonic: usual.note, mode: ring === "major" ? "ionian" : "aeolian" },
      };
    }),
  );
}

/** The strumming patterns in 4/4: the builder counts in bars of four. */
const PATTERNS = PRESETS.filter((p) => p.meter[0] === 4 && p.meter[1] === 4);

type BuilderCommand =
  | "setProgressionKey" | "addChord" | "removeChord" | "setBars" | "reorder" | "cycleVoicing" | "lockVoicing" | "applyPreset"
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
  const kept = core.kept("progression");
  /** The key of the progression being built: the builder's own, kept on the device. */
  let key: Key = readKey(readJson(kept.read())) ?? FIRST_KEY;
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
    // The voicing on screen is the one that is kept, fixed by the player or not.
    return progressionRecipe(key, slots, voiced(), { patternId, bpm: tempo }, core.instrument());
  }

  const commands: ProgressionBuilder["commands"] = {
    setProgressionKey(tonic, mode) {
      key = { tonic, mode };
      kept.write(JSON.stringify(key));
      deps.onChange();
    },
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
      const chords = preset === undefined ? undefined : resolvePreset(preset, key);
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
      const picks = voiced();
      return memo("state", [slots, picks, key, patternId, tempo, error], () => ({
        key: keyChoice(key),
        vm: progressionVM(key, slots.map((s) => ({ chord: s.chord, beats: s.bars * BEATS })), null),
        circle: memo("circle", [key], () => circleOf(key)),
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
        presets: memo("presets", [key], () => PROGRESSION_PRESETS.filter((p) => resolvePreset(p, key).ok).map((p) => ({ value: p.id, label: presetLabel(p, key) }))),
        patterns: memo("patterns", [], () => PATTERNS.map((p) => ({ value: p.id, label: p.name }))),
        patternId,
        tempo,
        error,
      }));
    },
  };
}
