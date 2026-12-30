/** What a search of the Library finds: every word that is typed may be anywhere, in any order, and one wrong letter in it is forgiven. */

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"] as const;
/** From this many letters a word may have a wrong one: a shorter one would be like half of the names there are. */
const FORGIVEN_FROM = 4;

/** The pieces of a text between spaces, each as its words, plain: small letters, no accents, no punctuation but the sharp of a note. */
function piecesOf(text: string): string[][] {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\u266f/g, "#")
    .replace(/\u266d/g, "b")
    .split(/\s+/u)
    .map((piece) => piece.split(/[^\p{L}\p{N}#]+/u).filter((w) => w !== ""))
    .filter((words) => words.length > 0);
}

/** What a search reads of an item. */
export interface Searched {
  readonly words: readonly string[];
  /** The words with a space around each. */
  readonly text: string;
  /** The days its row shows. */
  readonly days: readonly string[];
}

export function searchedOf(texts: readonly string[], days: readonly string[]): Searched {
  // A name with a mark inside is there as its parts and as one word: "AC/DC" is found by "ac dc" and by "acdc", "I\u2019ve" by "ive".
  const words = piecesOf(texts.join(" ")).flatMap((w) => (w.length > 1 ? [...w, w.join("")] : w[0] === "n" ? ["n", "and"] : w));
  return { words, text: ` ${words.join(" ")} `, days };
}

/** One word of a search. */
interface Asked {
  readonly word: string;
  /** Its parts, when it was typed with a mark inside. */
  readonly parts: readonly string[];
  /** The last one, which may be half typed. */
  readonly last: boolean;
  /** Typed as a day, or the beginning of one: "2026", "2026-11". */
  readonly day: string | null;
}

function askedOf(search: string): readonly Asked[] {
  const pieces = search.trim().split(/\s+/u).flatMap((typed) => piecesOf(typed).map((parts) => ({ typed, parts })));
  return pieces.map(({ typed, parts }, i) => ({ word: parts.join(""), parts, last: i === pieces.length - 1, day: /^\d{4}(-\d{0,2}(-\d{0,2})?)?$/.test(typed) ? typed : null }));
}

/** Whether a word, or the beginning of it, is the one typed but for one letter: a wrong one, one too few or too many, or two the wrong way around. */
export function nearly(typed: string, word: string): boolean {
  let i = 0;
  while (i < typed.length && typed[i] === word[i]) i++;
  if (i === typed.length) return true;
  const goesOn = (from: number, at: number): boolean => word.startsWith(typed.slice(from), at);
  return goesOn(i + 1, i + 1) || goesOn(i, i + 1) || goesOn(i + 1, i) || (typed[i] === word[i + 1] && typed[i + 1] === word[i] && goesOn(i + 2, i + 2));
}

/** How freely words are taken: as they are; the beginning of a month as that month too; with a wrong letter too. */
type Freedom = 0 | 1 | 2;

function inText(word: string, last: boolean, { text }: Searched): boolean {
  // One letter is a word of its own unless more of it may come, and two begin one: inside of words they are everywhere.
  if (word.length === 1 && !last) return text.includes(` ${word} `);
  return text.includes(word.length < 3 ? ` ${word}` : word);
}

function onDay({ word, day }: Asked, on: string, freedom: Freedom): boolean {
  if (day !== null) return on.startsWith(day);
  const month = MONTHS[Number(on.slice(5, 7)) - 1] ?? "";
  return word === month || (freedom > 0 && word.length >= 3 && month.startsWith(word));
}

function finds(asked: readonly Asked[], item: Searched, freedom: Freedom): boolean {
  const left = asked.filter(
    ({ word, parts, last }) =>
      !inText(word, last, item) &&
      !(parts.length > 1 && parts.every((p) => inText(p, false, item))) &&
      !(freedom === 2 && word.length >= FORGIVEN_FROM && item.words.some((w) => nearly(word, w))),
  );
  // What is left is about when, and all of it about one day: "november 2026".
  return left.length === 0 || item.days.some((on) => left.every((a) => onDay(a, on, freedom)));
}

/**
 * The items a search finds. Only when nothing has the words as they are typed is a wrong letter forgiven; `near` says that
 * it was. Without a word in the search it is all of them.
 */
export function find<T>(items: readonly T[], search: string, read: (item: T) => Searched): { found: readonly T[]; near: boolean } {
  const asked = askedOf(search);
  if (asked.length === 0) return { found: items, near: false };
  for (const freedom of [0, 1, 2] as const) {
    const found = items.filter((item) => finds(asked, read(item), freedom));
    if (found.length > 0) return { found, near: freedom === 2 };
  }
  return { found: [], near: false };
}
