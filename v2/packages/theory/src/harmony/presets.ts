import type {
  ChordQualityId,
  ChordSymbol,
  HarmonisedChord,
  Key,
  PresetDegree,
  PresetQuality,
  ProgressionPreset,
  Result,
  ResolvePresetFailure,
  ScaleDegreeNumber,
} from "@gt/contracts";
import { pc, spell } from "../notes/index.js";
import { SCALES } from "../scales/index.js";
import { harmonise } from "../chords/index.js";
import { MAJOR_STEPS, shiftNote, toPc } from "./shared.js";

/** Short form for a step: a degree with an optional flat. */
function d(degree: ScaleDegreeNumber, accidental?: -1 | 1): PresetDegree {
  return accidental === undefined ? { degree } : { degree, accidental };
}

function preset(
  id: string,
  name: string,
  degrees: PresetDegree[],
  qualities: PresetQuality[],
  minorQualities?: PresetQuality[],
): ProgressionPreset {
  const p: ProgressionPreset =
    minorQualities === undefined ? { id, name, degrees, qualities } : { id, name, degrees, qualities, minorQualities };
  p.degrees.forEach((x) => Object.freeze(x));
  Object.freeze(p.degrees);
  Object.freeze(p.qualities);
  if (p.minorQualities !== undefined) Object.freeze(p.minorQualities);
  return Object.freeze(p);
}

const all = (n: number, q: ChordQualityId): ChordQualityId[] => Array.from({ length: n }, () => q);

const TWELVE_BAR = [d(1), d(1), d(1), d(1), d(4), d(4), d(1), d(1), d(5), d(4), d(1), d(5)];
const QUICK_CHANGE = [d(1), d(4), d(1), d(1), d(4), d(4), d(1), d(1), d(5), d(4), d(1), d(5)];

/**
 * Our own list of common named progressions in scale-degree terms. Every
 * step carries a fixed quality, so each preset sounds as named in any key and
 * resolves in all 24 major and minor keys: a major-key progression asked for
 * in a minor key is played on that tonic as written (I V vi IV in A minor is
 * A E F#m D). Presets whose degrees also have a standard minor-key form give
 * `minorQualities` (the twelve-bar blues becomes i7 iv7 v7). One bar per step.
 * @public
 */
export const PROGRESSION_PRESETS: readonly ProgressionPreset[] = Object.freeze([
  preset("three-chord", "Three-chord rock (I-IV-V)", [d(1), d(4), d(5)], ["maj", "maj", "maj"], ["m", "m", "m"]),
  preset("four-chord-pop", "Four-chord pop (I-V-vi-IV)", [d(1), d(5), d(6), d(4)], ["maj", "maj", "m", "maj"]),
  preset("fifties", "Fifties ballad (I-vi-IV-V)", [d(1), d(6), d(4), d(5)], ["maj", "m", "maj", "maj"]),
  preset("minor-start-pop", "Pop from the relative minor (vi-IV-I-V)", [d(6), d(4), d(1), d(5)], ["m", "maj", "maj", "maj"]),
  preset("canon", "Canon sequence (I-V-vi-iii-IV-I-IV-V)", [d(1), d(5), d(6), d(3), d(4), d(1), d(4), d(5)], [
    "maj", "maj", "m", "m", "maj", "maj", "maj", "maj",
  ]),
  preset("two-five-one", "Jazz two-five-one (ii-V-I)", [d(2), d(5), d(1)], ["m7", "7", "maj7"], ["m7b5", "7", "m7"]),
  preset("jazz-turnaround", "Jazz turnaround (I-vi-ii-V)", [d(1), d(6), d(2), d(5)], ["maj7", "m7", "m7", "7"]),
  preset("twelve-bar-blues", "Twelve-bar blues", TWELVE_BAR, all(12, "7"), all(12, "m7")),
  preset("twelve-bar-quick-change", "Twelve-bar blues, quick change", QUICK_CHANGE, all(12, "7"), all(12, "m7")),
  preset(
    "minor-blues",
    "Minor blues (i-iv-bVI-V)",
    [d(1), d(1), d(1), d(1), d(4), d(4), d(1), d(1), d(6, -1), d(5), d(1), d(5)],
    ["m7", "m7", "m7", "m7", "m7", "m7", "m7", "m7", "7", "7", "m7", "7"],
  ),
  preset("andalusian", "Andalusian cadence (i-bVII-bVI-V)", [d(1), d(7, -1), d(6, -1), d(5)], ["m", "maj", "maj", "maj"]),
  preset("minor-rock-loop", "Minor rock loop (i-bVI-bIII-bVII)", [d(1), d(6, -1), d(3, -1), d(7, -1)], [
    "m", "maj", "maj", "maj",
  ]),
  preset("minor-climb", "Minor climb (i-bVII-bVI-bVII)", [d(1), d(7, -1), d(6, -1), d(7, -1)], ["m", "maj", "maj", "maj"]),
  preset("minor-circle", "Minor circle (i-iv-bVII-bIII)", [d(1), d(4), d(7, -1), d(3, -1)], ["m", "m", "maj", "maj"]),
  preset("mixolydian-vamp", "Mixolydian vamp (I-bVII-IV)", [d(1), d(7, -1), d(4)], ["maj", "maj", "maj"]),
  preset("dorian-vamp", "Dorian vamp (i-IV)", [d(1), d(4)], ["m7", "7"]),
]);

/** True when the key's mode has a minor third above its tonic. */
function hasMinorThird(key: Key): boolean {
  return SCALES[key.mode].intervals[2] === 3;
}

/**
 * Resolve a preset against a key in any mode. A step's root is the major
 * scale's degree on the key's tonic plus the step's accidental (the
 * Roman-numeral convention, so bVII in A minor is G), spelled by letter
 * arithmetic from the tonic (falling back to `spell` beyond double
 * accidentals). The quality is the step's entry in `minorQualities` when the
 * key's mode has a minor third and the preset has them, otherwise in
 * `qualities`; `'diatonic'`, or no list at all, takes the triad the key's
 * scale builds on that root. The slash bass is never set.
 *
 * Failures: `length-mismatch` when `qualities`, `minorQualities` or `bars` is
 * present and not one per degree (checked whichever list is used);
 * `non-diatonic-degree` when a `'diatonic'` step's root is not in the key's
 * scale, or the scale's triad on it has no chord name. A key whose mode is
 * not a known scale (own-key check, so `"toString"` and `"__proto__"` count as
 * unknown) fails with `non-diatonic-degree`: no scale to resolve against.
 * @public
 */
export function resolvePreset(preset: ProgressionPreset, key: Key): Result<ChordSymbol[], ResolvePresetFailure> {
  if (!Object.hasOwn(SCALES, key.mode)) {
    return { ok: false, reason: "non-diatonic-degree", message: `unknown key mode ${String(key.mode)}` };
  }
  const count = preset.degrees.length;
  for (const list of [preset.qualities, preset.minorQualities, preset.bars]) {
    if (list !== undefined && list.length !== count) {
      return { ok: false, reason: "length-mismatch", message: `preset ${preset.id} lists are not one per degree` };
    }
  }
  const qualities = (hasMinorThird(key) ? preset.minorQualities : undefined) ?? preset.qualities;
  const tonicPc = pc(key.tonic);
  let diatonic: HarmonisedChord[] | undefined;
  const chords: ChordSymbol[] = [];
  for (const [i, step] of preset.degrees.entries()) {
    const semitones = (MAJOR_STEPS[step.degree - 1] ?? 0) + (step.accidental ?? 0);
    const rootPc = toPc(tonicPc + semitones);
    const root = shiftNote(key.tonic, step.degree - 1, semitones) ?? spell(key, rootPc);
    const wanted = qualities?.[i] ?? "diatonic";
    if (wanted !== "diatonic") {
      chords.push({ root, quality: wanted });
      continue;
    }
    diatonic ??= harmonise(key.tonic, key.mode, "triad");
    const chord = diatonic.find((h) => pc(h.root) === rootPc)?.chord;
    if (chord === undefined || chord === null) {
      return {
        ok: false,
        reason: "non-diatonic-degree",
        message: `step ${i + 1} of preset ${preset.id} has no diatonic triad in this key`,
      };
    }
    chords.push({ root, quality: chord.quality });
  }
  return { ok: true, value: chords };
}
