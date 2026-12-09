import type {
  DetectKeyFailure,
  DetectKeyInput,
  KeyCandidate,
  MajorMinorMode,
  PitchClass,
  Result,
} from "@gt/contracts";
import { pc, preferFlats } from "../notes/index.js";
import { SCALES, scalePcs } from "../scales/index.js";
import { CHORDS, chordPcs } from "../chords/index.js";
import { plainName, toPc } from "./shared.js";

/** Weight of one unit of evidence inside (plus) or outside (minus) the key's scale. */
const FIT_WEIGHT = 10;
/** Weight of one unit of evidence that is a tone of the key's tonic triad. */
const TRIAD_WEIGHT = 1;
/** Bonus when the first or last chord sits on the key's tonic. */
const ANCHOR_ROOT = 2;
/** Further bonus when that chord's third also matches the key's mode. */
const ANCHOR_QUALITY = 2;
const MODES: readonly MajorMinorMode[] = ["ionian", "aeolian"];
const RESULT_SIZE = 3;

interface Tone {
  pc: PitchClass;
  weight: number;
}

/** The first or last item of the evidence, used to break ties between keys that fit equally. */
interface Anchor {
  root: PitchClass;
  /** The third of the anchoring chord; `undefined` for bare pitch classes and chords without a third. */
  third: "major" | "minor" | undefined;
  weight: number;
}

interface Evidence {
  tones: Tone[];
  anchors: Anchor[];
}

/** Upper bound on one weight; larger finite weights are clamped so scores stay finite. */
const MAX_WEIGHT = 1e6;

function weightOf(w: number | undefined): number {
  return w === undefined ? 1 : Number.isFinite(w) && w > 0 ? Math.min(w, MAX_WEIGHT) : 0;
}

function gather(input: DetectKeyInput): Evidence {
  if (input.kind === "chords") {
    const tones: Tone[] = [];
    const anchors: Anchor[] = [];
    input.chords.forEach((chord, i) => {
      if (!Object.hasOwn(CHORDS, chord.quality)) return;
      for (const p of chordPcs({ root: chord.root, quality: chord.quality })) tones.push({ pc: p, weight: 1 });
      if (i === 0 || i === input.chords.length - 1) {
        const intervals = CHORDS[chord.quality].intervals;
        const third = intervals.includes(4) ? "major" : intervals.includes(3) ? "minor" : undefined;
        anchors.push({ root: pc(chord.root), third, weight: 1 });
      }
    });
    return { tones, anchors };
  }
  const tones = input.pitchClasses
    .map((p, i) => ({ pc: toPc(p), weight: weightOf(input.weights?.[i]) }))
    .filter((t) => t.weight > 0);
  const first = tones[0];
  const last = tones[tones.length - 1];
  const anchors: Anchor[] = [];
  if (first !== undefined) anchors.push({ root: first.pc, third: undefined, weight: first.weight });
  if (last !== undefined && tones.length > 1) anchors.push({ root: last.pc, third: undefined, weight: last.weight });
  return { tones, anchors };
}

function scoreKey(tonic: PitchClass, mode: MajorMinorMode, evidence: Evidence): number {
  const scale = new Set<number>(scalePcs(tonic, mode));
  const third = mode === "ionian" ? 4 : 3;
  const triad = new Set<number>([tonic, toPc(tonic + third), toPc(tonic + 7)]);
  let score = 0;
  for (const t of evidence.tones) {
    score += (scale.has(t.pc) ? FIT_WEIGHT : -FIT_WEIGHT) * t.weight;
    if (triad.has(t.pc)) score += TRIAD_WEIGHT * t.weight;
  }
  const wanted = mode === "ionian" ? "major" : "minor";
  for (const a of evidence.anchors) {
    if (a.root !== tonic) continue;
    score += ANCHOR_ROOT * a.weight;
    if (a.third === wanted) score += ANCHOR_QUALITY * a.weight;
  }
  return score;
}

/**
 * Rank the 24 major and minor keys against a chord list or a weighted
 * pitch-class list and return the best three, best first.
 *
 * Score: each unit of evidence (a chord tone counts 1; a pitch class counts
 * its weight, default 1, non-positive or non-finite weights count 0) adds 10
 * when it is in the key's scale and subtracts 10 when it is not, and adds 1
 * when it is a tone of the key's tonic triad. Ties between equally fitting
 * keys (a major key and its relative minor) break on the first and last
 * chord: +2 when its root is the key's tonic, +2 more when its third matches
 * the key's mode. For pitch classes the first and last tone anchor the same
 * way, scaled by their weights. Equal scores order by tonic pitch class, major
 * before minor. Tonics are spelled with the key signature of fewer
 * accidentals (`preferFlats`).
 *
 * Each weight is clamped to 1e6, so scores are always finite and the order is
 * well defined however large the input weights are. A chord with an unknown
 * quality (own-key check, so `"toString"` counts as unknown) never throws: it
 * is skipped and contributes no tones and no anchor.
 *
 * Fails with `no-candidates` when there is no evidence: no chords (or only
 * chords with unknown qualities), or no pitch class with a positive weight.
 * @public
 */
export function detectKey(input: DetectKeyInput): Result<KeyCandidate[], DetectKeyFailure> {
  const evidence = gather(input);
  if (evidence.tones.length === 0) {
    return { ok: false, reason: "no-candidates", message: "no chords or weighted pitch classes to judge" };
  }
  const ranked: { tonic: PitchClass; mode: MajorMinorMode; score: number }[] = [];
  for (let t = 0; t < 12; t++) {
    for (const mode of MODES) {
      const tonic = t as PitchClass;
      ranked.push({ tonic, mode, score: scoreKey(tonic, mode, evidence) });
    }
  }
  ranked.sort((a, b) => b.score - a.score);
  return {
    ok: true,
    value: ranked.slice(0, RESULT_SIZE).map((r) => ({
      key: { tonic: plainName(r.tonic, preferFlats(r.tonic, SCALES[r.mode])), mode: r.mode },
      score: r.score,
    })),
  };
}
