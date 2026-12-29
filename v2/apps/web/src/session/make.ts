/** Pieces the app makes itself: exercises, strumming patterns and progressions, from what is saved of them. */

import type { ChordSymbol, ExerciseInput, Instrument, Key, Lens, Result, Score, StrumChange, StrumPattern, Track, Voicing } from "@gt/contracts";
import { arpeggioShapes, assignFingers, describeVoicing, selectVoicings, voicings } from "@gt/fretboard";
import { STRUM_PATTERNS, exercise, parsePattern, strumChanges, strumScore, type StrumPreset } from "@gt/generators";
import { bandPlan, mixOf, swingWith } from "./band";
import { instrumentOf } from "./core";
import type { PreparedPiece } from "./host/protocol";
import { chordOf, chordText, isArpeggio } from "./music";
import { preparePiece } from "./piece";
import type { ExerciseRecipe, ProgressionRecipe } from "./storage/types";

/** The key a chord is home in: what a drill on one chord is called in the player, whatever key the scales were left in. */
export const homeKey = ({ root, quality }: ChordSymbol): Key => ({ tonic: root, mode: /^m(?!aj)/.test(quality) || quality === "dim" ? "aeolian" : "ionian" });

/** A piece, or why there is none in words for the player. */
export type Made<T = PreparedPiece> = { ok: true; value: T } | { ok: false; reason: string; message: string };

/** A refusal in words for the player. */
export const no = (reason: string, message: string): Extract<Made, { ok: false }> => ({ ok: false, reason, message });
const fromResult = (r: Result<PreparedPiece, string>): Made =>
  r.ok ? r : no("not-playable", "This could not be made ready to play. Try other settings.");
const NO_INSTRUMENT = no("no-instrument", "This was made for a tuning the app cannot use.");

/** The generators give their one track this id. */
const TRACK = "track-1";

// ---------------------------------------------------------------------------
// Exercises

export function exerciseInput(recipe: ExerciseRecipe, instrument: Instrument): ExerciseInput {
  return { lens: recipe.lens, instrument, ...recipe.settings, bpm: recipe.bpm };
}

export function exercisePiece(recipe: ExerciseRecipe): Made {
  const instrument = instrumentOf(recipe.tuning, recipe.capo);
  if (instrument === undefined) return NO_INSTRUMENT;
  const r = exercise(exerciseInput(recipe, instrument));
  if (!r.ok) {
    if (r.reason !== "empty-lens") return no(r.reason, "This pattern does not fit this view. Try another pattern, or a view with more notes.");
    const { chord } = recipe.lens;
    // A chord the arpeggio shapes do not have: say which one, and what is there to choose.
    return chord === undefined
      ? no(r.reason, "This view has no notes to practice. Choose another position or scale.")
      : no(r.reason, `${chordText(chord)} has no shape to practice on yet. Choose a major, minor, diminished, augmented or seventh chord, or a scale.`);
  }
  const { chord, scale, key } = recipe.lens;
  const made = fromResult(preparePiece(r.value, TRACK, { key: chord !== undefined && scale === undefined ? homeKey(chord) : key, lens: recipe.lens }));
  return made.ok ? { ok: true, value: inShape(made.value, recipe.lens, instrument) } : made;
}

/** An arpeggio in the fingers of its shape, which the neck shows before it plays: a note has the same finger at rest and while it sounds. */
function inShape(piece: PreparedPiece, { chord, scale, position }: Lens, instrument: Instrument): PreparedPiece {
  if (chord === undefined || scale !== undefined || position?.system !== "window" || !isArpeggio(chord.quality)) return piece;
  const r = arpeggioShapes(instrument, chord.root, chord.quality);
  const shape = r.ok
    ? r.value.find(({ notes }) => {
        const frets = notes.map((n) => n.fret);
        return Math.min(...frets) === position.loFret && Math.max(...frets) === position.hiFret;
      })
    : undefined;
  if (shape === undefined) return piece;
  const events = piece.timeline.events.map((e) => {
    const finger = shape.notes.find((n) => n.string === e.string && n.fret === e.fret)?.finger;
    return finger === undefined ? e : { ...e, finger, fingerSource: "inferred" as const, fingerConfidence: 1 };
  });
  return { ...piece, timeline: { ...piece.timeline, events } };
}

// ---------------------------------------------------------------------------
// Strumming

/** Patterns, easiest first. */
export const PRESETS: readonly StrumPreset[] = [...STRUM_PATTERNS].sort((a, b) => a.level - b.level);

const patterns = new Map<string, StrumPattern>();
/** A pattern of the list, ready for the generator; `swing` is that of the beat it is played to, and its own when left out. */
export function patternOf(preset: StrumPreset, swing = preset.swing): StrumPattern {
  const id = `${preset.id} ${String(swing)}`;
  const hit = patterns.get(id);
  if (hit !== undefined) return hit;
  const { meter, slotsPerBeat, tripletHand } = preset;
  const r = parsePattern(preset.text, { meter, slotsPerBeat, swing, tripletHand });
  if (!r.ok) throw new Error(`strumming pattern ${preset.id} is broken: ${r.reason}`);
  patterns.set(id, r.value);
  return r.value;
}

// ---------------------------------------------------------------------------
// Progressions

export interface VoicedChord {
  chord: ChordSymbol;
  /** Every way to play it. */
  options: readonly Voicing[];
  /** Index of the one in use, -1 when the chord cannot be played in this tuning. */
  pick: number;
}

/** Chooses a voicing per chord: the fixed ones as they are, the others for the shortest way between them. */
export function voiceChords(instrument: Instrument, chords: readonly { chord: ChordSymbol; voicing: number | null }[]): VoicedChord[] {
  const known = new Map<string, readonly Voicing[]>();
  const all = chords.map(({ chord, voicing }) => {
    const name = chordText(chord);
    let options = known.get(name);
    if (options === undefined) {
      const r = voicings(instrument, chord);
      options = r.ok ? r.value : [];
      known.set(name, options);
    }
    return { chord, options, fixed: voicing === null || options.length === 0 ? null : Math.min(options.length - 1, Math.max(0, voicing)) };
  });
  const playable = all.filter((c) => c.options.length > 0);
  const r = selectVoicings(
    playable.map((c) => c.chord),
    playable.map((c) => c.options),
    { locks: playable.flatMap((c, chord) => (c.fixed === null ? [] : [{ chord, candidate: c.fixed }])), loop: true },
  );
  const picks = new Map(playable.map((c, i) => [c, r.ok ? (r.value.picks[i] ?? 0) : (c.fixed ?? 0)]));
  return all.map((c) => ({ chord: c.chord, options: c.options, pick: picks.get(c) ?? -1 }));
}

/** A shape given by its frets, with its fingers and the tone on each string. `null` where the hand cannot hold it. */
export function shapeOf(instrument: Instrument, chord: ChordSymbol, frets: Voicing["frets"]): Voicing | null {
  const held = frets.filter((f): f is number => f !== null && f > 0);
  const bare: Voicing = {
    frets: [...frets],
    fingers: frets.map((f) => (f === 0 ? 0 : null)),
    barres: [],
    baseFret: held.length === 0 || frets.includes(0) || Math.max(...held) <= 4 ? 1 : Math.min(...held),
    toneRoles: [],
    omitted: [],
    source: "generated",
    difficulty: 0,
  };
  const { roles, omitted } = describeVoicing(bare, chord, instrument);
  const r = assignFingers({ ...bare, toneRoles: roles, omitted: omitted.map((o) => o.interval) });
  return r.ok ? r.value : null;
}

/** What a progression is made from: the chords for their bars, each in the voicing that `picks` chose, strummed in a pattern at a tempo. `exact` keeps the shapes by their frets, where they are not the ones a chord is known by. */
export function progressionRecipe(
  key: Key,
  chords: readonly { chord: ChordSymbol; bars: number }[],
  picks: readonly VoicedChord[],
  strum: { patternId: string; bpm: number },
  { tuning, capo }: Instrument,
  exact = false,
): ProgressionRecipe {
  return {
    kind: "progression",
    key,
    chords: chords.map((c, i) => {
      const v = picks[i];
      const frets = exact ? v?.options[v.pick]?.frets : undefined;
      return { name: chordText(c.chord), bars: c.bars, voicing: exact ? 0 : Math.max(0, v?.pick ?? 0), ...(frets === undefined ? {} : { frets: [...frets] }) };
    }),
    patternId: strum.patternId,
    bpm: strum.bpm,
    tuning,
    capo,
  };
}

/** Joins one-chord scores of one track end to end. */
function join(parts: readonly Score[], title: string): Score | undefined {
  const [first] = parts;
  const track = first?.tracks[0];
  if (first === undefined || track === undefined) return undefined;
  const bars: Track["bars"] = [];
  for (const part of parts) {
    const offset = bars.length;
    for (const bar of part.tracks[0]?.bars ?? []) {
      bars.push(
        offset === 0
          ? bar
          : {
              voices: bar.voices.map((voice) =>
                voice.map((beat) => ({
                  ...beat,
                  notes: beat.notes.map((n) => (n.tieFrom === undefined ? n : { ...n, tieFrom: { ...n.tieFrom, bar: n.tieFrom.bar + offset } })),
                })),
              ),
            },
      );
    }
  }
  return { ...first, title, masterBars: parts.flatMap((p) => p.masterBars), tracks: [{ ...track, bars }] };
}

/** The score with the fingers of the shape on its notes: a shape given by its frets is held as its box shows it. */
function heldIn(score: Score, { fingers }: Voicing): Score {
  return {
    ...score,
    tracks: score.tracks.map((t) => ({
      ...t,
      bars: t.bars.map((b) => ({
        ...b,
        voices: b.voices.map((voice) =>
          voice.map((beat) => ({
            ...beat,
            notes: beat.notes.map((n) => {
              const finger = fingers[n.string - 1];
              return finger === null || finger === undefined || finger === 0 ? n : { ...n, finger };
            }),
          })),
        ),
      })),
    })),
  };
}

const QUARTER = 960;

/** The quarter notes in a bar of a pattern, which is what a beat of a song is counted in. */
export const barBeats = ({ meter }: StrumPreset): number => (meter[0] * 4) / meter[1];

/** Chords that each last their own number of beats, strummed in a pattern that runs on over the bars, with `lead` beats of silence before the first. */
export function changesPiece(
  key: Key,
  chords: readonly { pick: VoicedChord; beats: number }[],
  { preset, bpm, lead }: { preset: StrumPreset; bpm: number; lead: number },
  instrument: Instrument,
  title: string,
): Made {
  const held = new Map<Voicing, Voicing>();
  const changes: StrumChange[] = [];
  for (const { pick, beats } of chords) {
    const voicing = pick.options[pick.pick];
    if (voicing === undefined) return no("no-voicing", `${chordText(pick.chord)} cannot be played in this tuning.`);
    let fingered = held.get(voicing);
    if (fingered === undefined) {
      const r = assignFingers(voicing);
      fingered = r.ok ? r.value : voicing;
      held.set(voicing, fingered);
    }
    changes.push({ voicing: fingered, chord: pick.chord, ticks: beats * QUARTER });
  }
  const r = strumChanges(patternOf(preset), changes, { instrument, bpm, lead: lead * QUARTER });
  return r.ok ? fromResult(preparePiece({ ...r.value, title }, TRACK, { key })) : no(r.reason, "This strumming pattern could not be played on these chords.");
}

/** The band of a recipe, for the player: what it plays under the chords, and how loud each part is. */
function bandOf({ band, chords, patternId, tuning, capo }: ProgressionRecipe): Pick<PreparedPiece, "band"> {
  const preset = PRESETS.find((p) => p.id === patternId) ?? PRESETS[0];
  const instrument = instrumentOf(tuning, capo);
  if (band === undefined || preset === undefined || instrument === undefined) return {};
  const named = chords.flatMap(({ name, bars }) => {
    const chord = chordOf(name);
    return chord === undefined ? [] : [{ chord, bars }];
  });
  const plan = bandPlan(band, preset, named, patternOf(preset), instrument);
  return { band: { backing: plan ?? { ppq: 960, meter: preset.meter, bars: 0, drums: [], comping: [], bass: [] }, mix: mixOf(band) } };
}

/** `lens` is what the neck shows while it plays; left out, each chord in turn. `swing` is as in {@link progressionScore}. */
export function progressionPiece(recipe: ProgressionRecipe, title: string, lens?: Lens, swing?: number): Made {
  const score = progressionScore(recipe, title, swing);
  if (!score.ok) return score;
  const made = fromResult(preparePiece(score.value, TRACK, { key: recipe.key, ...(lens === undefined ? {} : { lens }) }));
  return made.ok ? { ok: true, value: { ...made.value, ...bandOf(recipe) } } : made;
}

/** The chords of a progression strummed, one after the other, as one score; the drill through the keys is made of it too. It swings as `swing` says, else as its band does, else as its pattern is written. */
export function progressionScore(recipe: ProgressionRecipe, title: string, swing?: number): Made<Score> {
  const instrument = instrumentOf(recipe.tuning, recipe.capo);
  if (instrument === undefined) return NO_INSTRUMENT;
  const preset = PRESETS.find((p) => p.id === recipe.patternId) ?? PRESETS[0];
  if (preset === undefined || recipe.chords.length === 0) return no("no-chords", "Add at least one chord first.");
  const strum = patternOf(preset, swing ?? (recipe.band === undefined ? undefined : swingWith(recipe.band, preset)));
  const chords: { chord: ChordSymbol; voicing: number | null }[] = [];
  for (const c of recipe.chords) {
    const chord = chordOf(c.name);
    if (chord === undefined) return no("unknown-chord", `"${c.name}" is not a chord the app knows.`);
    chords.push({ chord, voicing: c.voicing });
  }
  const parts: Score[] = [];
  for (const [i, v] of voiceChords(instrument, chords).entries()) {
    const frets = recipe.chords[i]?.frets;
    // One of the shapes the chord is known by is held as its box shows it; any other gets the fingers that suit it.
    const known = frets === undefined ? undefined : v.options.find((o) => o.frets.length === frets.length && o.frets.every((f, s) => f === frets[s]));
    const voicing = known ?? (frets === undefined ? null : shapeOf(instrument, v.chord, frets)) ?? v.options[v.pick];
    if (voicing === undefined) return no("no-voicing", `${chordText(v.chord)} cannot be played in this tuning.`);
    const fingered = known === undefined ? assignFingers(voicing) : { ok: true as const, value: known };
    const r = strumScore(strum, fingered.ok ? fingered.value : voicing, {
      instrument,
      bpm: recipe.bpm,
      bars: recipe.chords[i]?.bars ?? 1,
      chord: v.chord,
    });
    if (!r.ok) return no(r.reason, "This strumming pattern could not be played on these chords.");
    parts.push(frets === undefined ? r.value : heldIn(r.value, fingered.ok ? fingered.value : voicing));
  }
  const score = join(parts, title);
  return score === undefined ? no("no-chords", "Add at least one chord first.") : { ok: true, value: score };
}

