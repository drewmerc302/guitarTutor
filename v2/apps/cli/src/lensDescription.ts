import type { ChordSymbol, KeyMode, Lens, LensPosition, ScaleId } from "@gt/contracts";
import { SCALES, getScale, parseChord, parseNote } from "@gt/theory";
import { CliError } from "./pipeline.js";

/** Grammar text shown by `gt --help`. */
export const LENS_GRAMMAR = `"<tonic> <scale> [box N | caged <letter> | 3nps N] [over <chord>]"`;

const STOP = new Set(["box", "caged", "3nps", "over"]);

function findScale(words: string[]): ScaleId | undefined {
  const spaced = words.join(" ").toLowerCase();
  const dashed = words.join("-").toLowerCase();
  const direct = getScale(dashed);
  if (direct.ok) return direct.value.id;
  for (const def of Object.values(SCALES)) {
    if (def.name.toLowerCase() === spaced || def.aliases.some((a) => a.toLowerCase() === spaced)) return def.id;
  }
  if (spaced === "major") return "ionian";
  if (spaced === "minor" || spaced === "natural minor") return "aeolian";
  return undefined;
}

/** A mode to put in the key: the scale itself when it is a seven-note mode, else major or minor by its third. */
function keyModeFor(scale: ScaleId): KeyMode {
  const def = getScale(scale);
  if (def.ok && def.value.parent !== undefined) return scale as KeyMode;
  const intervals = def.ok ? def.value.intervals : [];
  return intervals.includes(3) && !intervals.includes(4) ? "aeolian" : "ionian";
}

/**
 * Parses a lens description of {@link LENS_GRAMMAR}. Throws {@link CliError}
 * for text it does not understand.
 */
export function parseLensDescription(description: string): Lens {
  const words = description.trim().split(/\s+/).filter((w) => w !== "");
  const bad = (why: string): CliError => new CliError(`cannot read lens "${description}": ${why}`);
  const first = words[0];
  if (first === undefined) throw bad("empty description");
  const tonic = parseNote(first);
  if (!tonic.ok) throw bad(`"${first}" is not a note`);

  let i = 1;
  const scaleWords: string[] = [];
  while (i < words.length && !STOP.has((words[i] as string).toLowerCase())) scaleWords.push(words[i++] as string);
  if (scaleWords.length === 0) throw bad("no scale given");
  const scale = findScale(scaleWords);
  if (scale === undefined) throw bad(`unknown scale "${scaleWords.join(" ")}"`);

  let position: LensPosition | undefined;
  let chord: ChordSymbol | undefined;
  while (i < words.length) {
    const word = (words[i++] as string).toLowerCase();
    const arg = words[i];
    if (arg === undefined) throw bad(`"${word}" needs a value`);
    if (word === "box" || word === "3nps") {
      if (!/^\d+$/.test(arg)) throw bad(`"${word}" needs a number, got "${arg}"`);
      position = { system: word, id: `${word}-${arg}` };
      i++;
    } else if (word === "caged") {
      position = { system: "caged", id: arg.toUpperCase() };
      i++;
    } else if (word === "over") {
      const text = words.slice(i).join(" ");
      const parsed = parseChord(text);
      if (!parsed.ok) throw bad(`"${text}" is not a chord`);
      chord = parsed.value;
      i = words.length;
    } else {
      throw bad(`unexpected "${word}"`);
    }
  }

  const lens: Lens = {
    key: { tonic: tonic.value, mode: keyModeFor(scale) },
    scale,
    degreesRelativeTo: "key",
    labels: "degree",
    colorBy: "role",
    ghosts: false,
  };
  if (position !== undefined) lens.position = position;
  if (chord !== undefined) lens.chord = chord;
  return lens;
}
