/** The writer: a read song as alphaTex, which the app's importer reads as it reads any other file. */

import { BASES, type Bar, type Beat, type Note, type Song } from "./model";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;

export function midiName(m: number): string {
  return `${NOTE_NAMES[((m % 12) + 12) % 12] ?? "C"}${String(Math.floor(m / 12) - 1)}`;
}

/** Splits a length in ticks into (base, dots) pieces, longest first; dots are 0 or 1. */
export function durationTokens(ticks: number): { base: number; dots: number }[] {
  const out: { base: number; dots: number }[] = [];
  let left = ticks;
  const bases = Object.entries(BASES)
    .map(([b, t]) => ({ base: Number(b), t }))
    .sort((a, b) => b.t - a.t);
  for (const { base, t } of bases) {
    while (left >= t * 1.5) {
      out.push({ base, dots: 1 });
      left -= Math.trunc(t * 1.5);
    }
    while (left >= t) {
      out.push({ base, dots: 0 });
      left -= t;
    }
  }
  return out;
}

function noteTex(n: Note, grace = false): string {
  const fx: string[] = [];
  if (grace) fx.push("gr", "bb");
  if (n.tie) fx.push("-");
  if (n.dead) fx.push("x");
  if (n.ghost) fx.push("g");
  if (n.harmonic) fx.push("nh");
  if (n.link === "hammer" || n.link === "pull") fx.push("h");
  else if (n.link === "slide") fx.push("sl");
  if (n.bend !== null && n.bend !== 0) {
    const q = Math.round(n.bend * 2);
    fx.push(n.release ? `be bendRelease (0 0 20 ${String(q)} 40 ${String(q)} 60 0)` : `be bend (0 0 30 ${String(q)} 60 ${String(q)})`);
  }
  if (n.slideIn !== null) fx.push(n.slideIn === "below" ? "sib" : "sia");
  if (n.slideOut !== null) fx.push(n.slideOut === "down" ? "sod" : "sou");
  if (n.vibrato) fx.push("v");
  if (n.palmMute) fx.push("pm");
  if (n.letRing) fx.push("lr");
  const base = `${String(n.fret)}.${String(n.string)}`;
  return fx.length > 0 ? `${base}{${fx.join(" ")}}` : base;
}

function beatTex(notes: readonly Note[], dur: string, grace = false): string {
  const [only] = notes;
  if (notes.length === 1 && only !== undefined) return `${noteTex(only, grace)}.${dur}`;
  return `(${notes.map((n) => noteTex(n, grace)).join(" ")}).${dur}`;
}

function durString(base: number, dots: number, tuplet: number | null): string {
  const fx: string[] = [];
  if (dots > 0) fx.push(dots === 1 ? "d" : "dd");
  if (tuplet !== null) fx.push(`tu ${String(tuplet)}`);
  return fx.length > 0 ? `${String(base)}{${fx.join(" ")}}` : String(base);
}

function beatParts(b: Beat): string[] {
  const parts: string[] = [];
  for (const g of b.grace) parts.push(beatTex([g], "32", true));
  if (b.base !== null) {
    const d = durString(b.base, b.dots, b.tuplet);
    parts.push(b.rest || b.notes.length === 0 ? `r.${d}` : beatTex(b.notes, d));
    return parts;
  }
  // Only a length is known: written as the notes of that length, tied on by rests when it takes several.
  let first = true;
  for (const { base, dots } of durationTokens(Math.max(b.dur ?? 0, 60))) {
    const d = durString(base, dots, null);
    parts.push(first && !b.rest && b.notes.length > 0 ? beatTex(b.notes, d) : `r.${d}`);
    first = false;
  }
  return parts;
}

function barTex(bar: Bar): string {
  const parts = bar.beats.flatMap(beatParts);
  return parts.length > 0 ? parts.join(" ") : "r.1";
}

/** Makes text safe inside an alphaTex string: no quote or backslash, no line break. */
function quoted(text: string): string {
  return `"${text.replace(/[\\"\r\n\s]+/g, " ").trim()}"`;
}

/** The song as alphaTex: title, tempo, tuning, then one line per bar. */
export function toAlphaTex(song: Song): string {
  const lines = [
    `\\title ${quoted(song.title)}`,
    ...(song.artist === "" ? [] : [`\\artist ${quoted(song.artist)}`]),
    `\\tempo ${String(song.tempo)}`,
    '\\track "Guitar"',
    "\\staff {tabs}",
    `\\tuning (${song.tuning.map(midiName).join(" ")})`,
  ];
  let prev: string | null = null;
  for (const bar of song.bars) {
    const meta: string[] = [];
    const ts = `${String(bar.timeSig[0])} ${String(bar.timeSig[1])}`;
    if (ts !== prev) {
      meta.push(`\\ts ${ts}`);
      prev = ts;
    }
    lines.push(`${[...meta, barTex(bar)].join(" ")} |`);
  }
  return `${lines.join("\n")}\n`;
}
