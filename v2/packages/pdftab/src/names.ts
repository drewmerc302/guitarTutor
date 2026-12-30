/** Which lines of a heading are the names of the song and who plays it, and which only say how it is played or by whom it was typed. */

const NOTE = "[A-Ga-g][#♯b♭]?";

/** How the guitar is tuned, a capo, how fast it goes, which part it is. An engraver prints these under the names, so none stands after them. */
const HOW_IT_IS_PLAYED = [
  /\btuning\b/i,
  new RegExp(`^(?:drop(?:ped)?|open)[- ]${NOTE}m?$`, "i"),
  new RegExp(`^(?:standard(?: ${NOTE})?|${NOTE} standard)$`, "i"),
  /^(?:all |guitars? |strings? )*(?:tuned? )?(?:down )?(?:a |one )?(?:1\/2|½|half|whole|full|\d)[- ]?steps?(?: (?:down|up|lower))?$/i,
  /^tuned? (?:down|up|to)\b/i,
  new RegExp(`^\\S{0,2}\\s*=\\s*${NOTE}$`, "u"),
  /^\(?(?:no )?capo\b(?:.*\d.*)?\)?$/i,
  /=\s*\d{2,3}\b|\b\d{2,3}\s*bpm\b/i,
  /^moderate(?:ly)?\b.{0,20}$/i,
  /^\(?(?:(?:lead|rhythm|main|solo|acoustic|electric|clean|dist(?:orted|ortion|\.)?|overdriven?|steel|nylon|classical|left|right|both|all|\d+[- ]string)\s+)*(?:guitars?|gtrs?\.?|bass|track|voice|staff)(?:\s*(?:\(?(?:solo|lead|rhythm|left|right|acoustic|electric|\d+|[IVX]+|[A-Z])\)?))*\)?$/i,
  /^(?:el|ac)\.\s?g/i,
  /^\(?(?:lead|rhythm|acoustic|electric)\)?$/i,
];

/** The song has begun: a part of it, a mark over the notes, the letters of the tab staff, a sign of a music font. */
const THE_TAB = [/^(?:intro|verse|(?:pre-?)?chorus|bridge|interlude|(?:main )?riff|solo|outro)\b(?:\s*\d+)?:?$/i, /^(?:full|sl\.?|[HPTAB]|P\.\s?M\.?|let ring|[¼½¾]|1\/[24])$/i, /[\uE000-\uF8FF]/];

/** Who wrote it down, whose rights it is, where it was found: these may stand among the names. */
const BY = /\b(?:words|music|lyrics?|written|transcribed|transcription|tabbed|tabs?|tablature|arranged|arrangement|arr\.|composed|cover(?:ed)?|sequenced|edited|notated|created|generated|engraved)\b.*\b(?:by|using)\b.*$/i;
const NO_NAME = [/^\(.*\)$/, /^public domain$/i, /^(?:copyright|©|\(c\)|all rights reserved|(?:19|20)\d\d\s+\S)/i, /https?:|\bwww\.|\.(?:com|net|org)\b/i, /^from the\b.*\balbum\b/i, /^(?:album|studio|live|original) version\b/i, /^as (?:recorded|performed|played)\b/i, /\bFirefox\b/, /\bpage\b.*\d|\d+ of \d+$/i, /^\d[\d\s/:.,-]*\S{0,2}$/, /---/];
const PLAYED_BY = /^\s*as (?:recorded|performed|played) by:?\s+(.+)$/i;

/** Some engravers print a heading twice, a hair apart, to make it bold: "Slow RiverSlow River". */
const once = (l: string): string => (l.length % 2 === 0 && l.slice(0, l.length / 2) === l.slice(l.length / 2) ? l.slice(0, l.length / 2) : l);

/** What a line says apart from who wrote it down; letters joined into one character are parted. */
const bare = (l: string): string => l.replace(/[\uFB00-\uFB06]/g, (c) => c.normalize("NFKC")).replace(BY, "").replace(/[\s,:(\u2013-]+$/, "").trim();

/** Title and artist from the lines at the head of a tab; each is empty when the page does not say it. */
export function namesIn(text: string): { title: string; artist: string } {
  const lines = text
    .split("\n", 40)
    .map((l) => once(l.trim()))
    .filter((l) => l !== "");
  let title = "";
  let artist = "";
  let before = "";
  for (const line of lines) {
    if ([...HOW_IT_IS_PLAYED, ...THE_TAB].some((r) => r.test(line))) break;
    const by = PLAYED_BY.exec(line)?.[1];
    if (by !== undefined) {
      artist = bare(by);
      if (title !== "") break;
      continue;
    }
    const name = bare(line);
    // A name has a letter, and more than one: a tab staff begins with the letters T, A and B under one another.
    if (name.length < 2 || !/\p{L}/u.test(name) || line === before || NO_NAME.some((r) => r.test(name))) continue;
    before = line;
    if (title === "") {
      title = name;
      if (artist !== "") break;
      continue;
    }
    // A sentence, or where it was played, is no artist.
    if (!/^live (?:at|in|from)\b/i.test(name) && !(name.endsWith(".") && name.split(" ").length > 3)) artist = name;
    break;
  }
  return { title, artist: title === "" ? "" : artist };
}
