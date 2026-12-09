import type {
  ChordScaleSource,
  ChordSymbol,
  Key,
  NoteName,
  ParentScaleId,
  PitchClass,
  ScaleForChordCandidate,
} from "@gt/contracts";
import { pc, preferFlats } from "../notes/index.js";
import { SCALES, characteristicTones, modesOf, parentOf, scalePcs } from "../scales/index.js";
import { CHORDS, chordPcs } from "../chords/index.js";
import { plainName, toPc, shiftNote } from "./shared.js";

/** Containing every chord tone outweighs everything else. */
const CONTAINS_ALL = 1000;
/** A dominant chord's candidate that lacks the chord's tritone drops below every other candidate. */
const TRITONE_MISSING = -2000;
/** Per tone shared with the key's scale: the key's own parent scale shares all seven. */
const KEY_FIT = 15;
/** Per chord tone the candidate contains, to order incomplete candidates. */
const PER_CHORD_TONE = 5;
/** The mode's characteristic tone is a chord tone. */
const CHARACTERISTIC_BONUS = 10;
/** Final tie-break by kind: a mode, then the pentatonic, then the arpeggio. */
const KIND_BASE: Readonly<Record<ChordScaleSource["kind"], number>> = { mode: 3, pentatonic: 2, arpeggio: 1 };
const PARENTS: readonly ParentScaleId[] = ["ionian", "melodic-minor", "harmonic-minor", "harmonic-major"];

/** The key whose parent scale `key.mode` is a mode of (the key itself when the mode has no parent). */
function parentKeyOf(key: Key): Key {
  const parent = parentOf(key.mode);
  if (parent === undefined) return { tonic: { ...key.tonic }, mode: key.mode };
  const offset = SCALES[parent.scale].intervals[parent.degree - 1] ?? 0;
  const tonicPc = toPc(pc(key.tonic) - offset);
  const tonic =
    shiftNote(key.tonic, -(parent.degree - 1), -offset) ?? plainName(tonicPc, preferFlats(tonicPc, SCALES[parent.scale]));
  return { tonic, mode: parent.scale };
}

interface Draft {
  source: ChordScaleSource;
  pcs: readonly PitchClass[];
  parentKey: Key;
  characteristic: readonly number[];
}

/**
 * Chord-scale choices over a chord in a key, best first.
 *
 * Candidates, in this order before ranking: every mode of the four parent
 * scales (major, melodic minor, harmonic minor, harmonic major) built on the
 * chord's root, the key's own parent scale first; when the key's mode has no
 * parent (double harmonic, Hungarian minor) and the chord sits on its tonic,
 * that scale too; the matching pentatonic on the root (minor pentatonic for a
 * chord with a minor third and no major third, major pentatonic otherwise);
 * and the chord's own arpeggio.
 *
 * Score: +1000 when the candidate contains every chord tone; +15 per tone
 * shared with the key's scale (so the mode of the key's own parent scale, which
 * shares all seven, leads among complete candidates); +5 per chord tone
 * contained; +10 when a mode's characteristic tone is a chord tone; -2000 when
 * the chord has a dominant tritone (major third and minor seventh) and the
 * candidate lacks either tone; then +3 mode, +2 pentatonic, +1 arpeggio.
 * Equal scores keep the order above.
 *
 * Each mode is tagged with the parent key it comes from (F Lydian in C major:
 * C ionian). The pentatonic and the arpeggio are tagged with the key's own
 * parent key. A slash bass is ignored. The chord's root is used as spelled.
 *
 * Every returned candidate owns its `root`, `source` and `parentKey` objects
 * (fresh copies, nothing shared between candidates or with module state). An
 * unknown chord quality or key mode (own-key check, so `"toString"` and
 * `"__proto__"` count as unknown) never throws: the result is an empty list.
 * @public
 */
export function scalesForChord(symbol: ChordSymbol, key: Key): ScaleForChordCandidate[] {
  if (!Object.hasOwn(CHORDS, symbol.quality) || !Object.hasOwn(SCALES, key.mode)) return [];
  const root = symbol.root;
  const rootPc = pc(root);
  const chordTones = chordPcs({ root, quality: symbol.quality });
  const keyScale = new Set<number>(scalePcs(pc(key.tonic), key.mode));
  const ownParentKey = parentKeyOf(key);
  const ownParent = parentOf(key.mode)?.scale;

  const drafts: Draft[] = [];
  const parents = ownParent === undefined ? PARENTS : [ownParent, ...PARENTS.filter((p) => p !== ownParent)];
  for (const parent of parents) {
    for (const mode of modesOf(parent)) {
      const degree = mode.parent?.degree ?? 1;
      const offset = SCALES[parent].intervals[degree - 1] ?? 0;
      const tonicPc = toPc(rootPc - offset);
      const tonic: NoteName =
        shiftNote(root, -(degree - 1), -offset) ?? plainName(tonicPc, preferFlats(tonicPc, SCALES[parent]));
      drafts.push({
        source: { kind: "mode", scale: mode.id },
        pcs: scalePcs(rootPc, mode.id),
        parentKey: { tonic, mode: parent },
        characteristic: characteristicTones(mode.id),
      });
    }
  }
  if (ownParent === undefined && rootPc === pc(key.tonic)) {
    drafts.push({
      source: { kind: "mode", scale: key.mode },
      pcs: scalePcs(rootPc, key.mode),
      parentKey: ownParentKey,
      characteristic: characteristicTones(key.mode),
    });
  }
  const intervals = CHORDS[symbol.quality].intervals;
  const pentatonic = intervals.includes(3) && !intervals.includes(4) ? "minor-pentatonic" : "major-pentatonic";
  drafts.push({
    source: { kind: "pentatonic", scale: pentatonic },
    pcs: scalePcs(rootPc, pentatonic),
    parentKey: ownParentKey,
    characteristic: [],
  });
  drafts.push({
    source: { kind: "arpeggio", quality: symbol.quality },
    pcs: chordTones,
    parentKey: ownParentKey,
    characteristic: [],
  });

  const third = toPc(rootPc + 4);
  const seventh = toPc(rootPc + 10);
  const hasTritone = chordTones.includes(third) && chordTones.includes(seventh);

  const scored = drafts.map((d) => {
    const have = new Set<number>(d.pcs);
    const covered = chordTones.filter((t) => have.has(t)).length;
    const containsChordTones = covered === chordTones.length;
    let score = KIND_BASE[d.source.kind] + PER_CHORD_TONE * covered;
    if (containsChordTones) score += CONTAINS_ALL;
    for (const p of have) if (keyScale.has(p)) score += KEY_FIT;
    if (d.characteristic.some((c) => chordTones.includes(toPc(rootPc + c)))) score += CHARACTERISTIC_BONUS;
    if (hasTritone && !(have.has(third) && have.has(seventh))) score += TRITONE_MISSING;
    const candidate: ScaleForChordCandidate = {
      root: { ...root },
      source: { ...d.source },
      parentKey: { tonic: { ...d.parentKey.tonic }, mode: d.parentKey.mode },
      containsChordTones,
      score,
    };
    return candidate;
  });
  return scored.sort((a, b) => b.score - a.score);
}
