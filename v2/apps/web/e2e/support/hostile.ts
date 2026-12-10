/**
 * Node-side builders of hostile score files for e2e/hostile.spec.ts (WP-44;
 * e2e/harness.spec.ts takes `gp3` from here too).
 *
 * The generators are ported from packages/importers/test/security.test.ts
 * (zip, gp3, gpifDocument, percussionGpif, whammyGpif, wavyLines, mxOne) and
 * extended for the shapes that test has no generator for (review 5 and 6 of
 * the WP-20 security gate). Everything is built in memory as bytes; nothing
 * here imports the importer.
 */

import { randomBytes } from "node:crypto";
import { deflateRawSync } from "node:zlib";

const bytesOf = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, "utf8"));

// ---------------------------------------------------------------------------
// zip (ported)

interface ZipSpec {
  name: string;
  data?: Uint8Array;
  deflate?: boolean;
  /** Declared sizes written to both headers instead of the real ones (an archive that lies). */
  declared?: { compressed: number; uncompressed: number };
}

/** A minimal zip (local headers, central directory, EOCD). */
export function zip(specs: readonly ZipSpec[]): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const spec of specs) {
    const name = Buffer.from(spec.name, "latin1");
    const raw = Buffer.from(spec.data ?? new Uint8Array(0));
    const body = spec.deflate ? deflateRawSync(raw) : raw;
    const compressed = spec.declared?.compressed ?? body.length;
    const uncompressed = spec.declared?.uncompressed ?? raw.length;
    const method = spec.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(compressed, 18);
    local.writeUInt32LE(uncompressed, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(method, 10);
    header.writeUInt32LE(compressed, 20);
    header.writeUInt32LE(uncompressed, 24);
    header.writeUInt16LE(name.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, name);
    offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(specs.length & 0xffff, 8);
  eocd.writeUInt16LE(specs.length & 0xffff, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, eocd]));
}

// ---------------------------------------------------------------------------
// GPIF (Guitar Pro 7 and later)

function gpifDocument(track: string, beatLists: readonly string[], rest: string, masterTrack = "<Tracks>0</Tracks>"): string {
  return (
    `<GPIF><Score><Title>x</Title></Score><MasterTrack>${masterTrack}</MasterTrack><Tracks><Track id="0"><Name>t</Name>${track}</Track></Tracks>` +
    `<MasterBars>${beatLists.map((_, b) => `<MasterBar><Time>4/4</Time><Bars>${b}</Bars></MasterBar>`).join("")}</MasterBars>` +
    `<Bars>${beatLists.map((_, b) => `<Bar id="${b}"><Voices>${b}</Voices></Bar>`).join("")}</Bars>` +
    `<Voices>${beatLists.map((list, b) => `<Voice id="${b}"><Beats>${list}</Beats></Voice>`).join("")}</Voices>${rest}` +
    `<Rhythms><Rhythm id="0"><NoteValue>Quarter</NoteValue></Rhythm></Rhythms></GPIF>`
  );
}

const gpifZip = (xml: string): Uint8Array => zip([{ name: "Content/score.gpif", data: bytesOf(xml), deflate: true }]);

/** Random printable text of `length` characters (base64 of random bytes: compresses about 1.3 to 1). */
function randomText(length: number): string {
  return randomBytes(Math.ceil((length * 3) / 4))
    .toString("base64")
    .slice(0, length)
    .replaceAll("+", "-")
    .replaceAll("/", "_");
}

/** A drum-kit GPIF (ported): `articulations` articulations in one element, `notes` percussion notes, 64 a beat. */
export function percussionGpif(o: { articulations: number; notes: number; name?: string; underName?: boolean }): Uint8Array {
  const listed = Array.from(
    { length: o.articulations },
    (_, a) => `<Articulation><InputMidiNumbers>${a}</InputMidiNumbers><OutputMidiNumber>${30 + (a % 60)}</OutputMidiNumber></Articulation>`,
  ).join("");
  const name = o.name ?? "e";
  const element = o.underName
    ? `<Element><Name>${name}${listed}</Name></Element>`
    : `<Element><Name>${name}</Name><Articulations>${listed}</Articulations></Element>`;
  const beats = Math.ceil(o.notes / 64);
  const beatXml = Array.from({ length: beats }, (_, b) => {
    const ids = Array.from({ length: Math.min(64, o.notes - 64 * b) }, (_, k) => 64 * b + k);
    return `<Beat id="${b}"><Rhythm ref="0"/><Notes>${ids.join(" ")}</Notes></Beat>`;
  }).join("");
  const noteXml = Array.from({ length: o.notes }, (_, k) => `<Note id="${k}"><InstrumentArticulation>${o.articulations - 1}</InstrumentArticulation></Note>`).join("");
  const list = Array.from({ length: beats }, (_, b) => b).join(" ");
  return gpifZip(gpifDocument(`<InstrumentSet><Type>drumKit</Type><Elements>${element}</Elements></InstrumentSet>`, [list], `<Beats>${beatXml}</Beats><Notes>${noteXml}</Notes>`));
}

/** A GPIF whose `definitions` beats each hold `whammies` Whammy elements, referenced `references` times in all (ported). */
export function whammyGpif(definitions: number, whammies: number, references: number): Uint8Array {
  let seed = 1;
  const next = (m: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % m;
  };
  const beatXml = Array.from({ length: definitions }, (_, d) => {
    const w = Array.from({ length: whammies }, () => `<Whammy originValue="${next(100)}" destinationOffset="${next(100)}"/>`).join("");
    return `<Beat id="${d}"><Rhythm ref="0"/><Notes>${d}</Notes>${w}</Beat>`;
  }).join("");
  const noteXml = Array.from(
    { length: definitions },
    (_, d) => `<Note id="${d}"><Properties><Property name="String"><String>${d % 6}</String></Property><Property name="Fret"><Fret>${d % 12}</Fret></Property></Properties></Note>`,
  ).join("");
  const perBar = Math.ceil(references / 100);
  const lists = Array.from({ length: 100 }, (_, b) => Array.from({ length: Math.max(0, Math.min(perBar, references - b * perBar)) }, () => next(definitions)).join(" "));
  return gpifZip(gpifDocument("", lists, `<Beats>${beatXml}</Beats><Notes>${noteXml}</Notes>`));
}

/**
 * R6-MEM3 (written here, no generator in the repo): `beats` beat references
 * over `beats / 100` bars of 100 beats (a few hundred beat definitions), and
 * `automations` tempo automations of the master track with varied values.
 */
export function tempoAutomationGpif(beats: number, automations: number): Uint8Array {
  let seed = 3;
  const next = (m: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % m;
  };
  const definitions = 200;
  const beatXml = Array.from({ length: definitions }, (_, d) => `<Beat id="${d}"><Rhythm ref="0"/></Beat>`).join("");
  const bars = Math.ceil(beats / 100);
  const lists = Array.from({ length: bars }, (_, b) => Array.from({ length: Math.min(100, beats - b * 100) }, () => next(definitions)).join(" "));
  const perBar = Math.ceil(automations / bars);
  const autos = Array.from({ length: automations }, (_, k) => {
    const bar = Math.min(bars - 1, Math.floor(k / perBar));
    const position = ((k % perBar) / perBar).toFixed(6);
    return `<Automation><Type>Tempo</Type><Linear>false</Linear><Bar>${bar}</Bar><Position>${position}</Position><Visible>true</Visible><Value>${40 + next(200)} 2</Value></Automation>`;
  }).join("");
  const masterTrack = `<Tracks>0</Tracks><Automations>${autos}</Automations>`;
  return gpifZip(gpifDocument("", lists, `<Beats>${beatXml}</Beats><Notes></Notes>`, masterTrack));
}

/** Random printable words: `randomText` with a fifth of its characters turned into spaces (about 0.2 of a word per character). */
function randomWords(length: number): string {
  return randomText(length).replace(/[a-m]/g, " ");
}

/**
 * The first 1.12 GB shape of the importer's table (written here): one track,
 * `bars` bars of `beatsPerBar` beats (every beat its own definition) and `notes`
 * notes spread evenly over the beats. Guitar notes (string and fret only).
 */
export function beatsAndNotesGpif(bars: number, beatsPerBar: number, notes: number): Uint8Array {
  const beats = bars * beatsPerBar;
  const noteOf = new Map<number, number>();
  for (let k = 0; k < notes; k++) noteOf.set(Math.floor((k * beats) / notes), k);
  const beatXml: string[] = [];
  for (let d = 0; d < beats; d++) {
    const k = noteOf.get(d);
    beatXml.push(k === undefined ? `<Beat id="${d}"><Rhythm ref="0"/></Beat>` : `<Beat id="${d}"><Rhythm ref="0"/><Notes>${k}</Notes></Beat>`);
  }
  const noteXml: string[] = [];
  for (let k = 0; k < notes; k++) {
    noteXml.push(`<Note id="${k}"><Properties><Property name="String"><String>${k % 6}</String></Property><Property name="Fret"><Fret>${k % 12}</Fret></Property></Properties></Note>`);
  }
  const lists = Array.from({ length: bars }, (_, b) => Array.from({ length: beatsPerBar }, (_, i) => b * beatsPerBar + i).join(" "));
  return gpifZip(gpifDocument("", lists, `<Beats>${beatXml.join("")}</Beats><Notes>${noteXml.join("")}</Notes>`));
}

/**
 * The second 1.12 GB shape of the importer's table (written here): `beats` beat
 * references over `definitions` beat definitions of one note each (100 beats a bar), and `lines`
 * track lyric lines of `chars` random characters each (words, so that alphaTab
 * has a syllable to give most beats), and `automations` tempo automations
 * (as many as the 16 M-character GPIF cap leaves room for).
 */
export function lyricLinesGpif(beats: number, definitions: number, lines: number, chars: number, automations = 0): Uint8Array {
  let seed = 5;
  const next = (m: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed % m;
  };
  const beatXml = Array.from({ length: definitions }, (_, d) => `<Beat id="${d}"><Rhythm ref="0"/><Notes>${d}</Notes></Beat>`).join("");
  const noteXml = Array.from(
    { length: definitions },
    (_, d) => `<Note id="${d}"><Properties><Property name="String"><String>${d % 6}</String></Property><Property name="Fret"><Fret>${d % 12}</Fret></Property></Properties></Note>`,
  ).join("");
  const bars = Math.ceil(beats / 100);
  const lists = Array.from({ length: bars }, (_, b) => Array.from({ length: Math.min(100, beats - b * 100) }, () => next(definitions)).join(" "));
  const lyrics = `<Lyrics>${Array.from({ length: lines }, () => `<Line><Text>${randomWords(chars)}</Text><Offset>0</Offset></Line>`).join("")}</Lyrics>`;
  const autos = Array.from(
    { length: automations },
    (_, k) => `<Automation><Type>Tempo</Type><Linear>false</Linear><Bar>${k % bars}</Bar><Position>0.5</Position><Visible>true</Visible><Value>${40 + next(200)} 2</Value></Automation>`,
  ).join("");
  const masterTrack = `<Tracks>0</Tracks><Automations>${autos}</Automations>`;
  return gpifZip(gpifDocument(lyrics, lists, `<Beats>${beatXml}</Beats><Notes>${noteXml}</Notes>`, masterTrack));
}

/** A GP7 zip: `padding` entries that declare 1,000 bytes and inflate to 20 MiB each (zeros), then a stored `score.gpif` of `gpif`. */
function lyingGp7(gpif: string, padding: number): Uint8Array {
  const zeros = new Uint8Array(20 * 1024 * 1024);
  const compressed = deflateRawSync(Buffer.from(zeros)).length;
  const pads = Array.from({ length: padding }, (_, i) => ({
    name: `Content/pad${i}.bin`,
    data: zeros,
    deflate: true,
    declared: { compressed, uncompressed: 1000 },
  }));
  return zip([...pads, { name: "Content/score.gpif", data: bytesOf(gpif) }]);
}

/** The importer table's "11 zip entries understating 20 MiB each, then a 16 M-character GPIF of empty elements" (stored, so the zip is about 16 MiB). */
export function lyingZipFlat(): Uint8Array {
  const chars = 16_000_000;
  return lyingGp7(`<GPIF>${"<E/>".repeat(Math.floor((chars - 13) / 4))}</GPIF>`, 11);
}

/** The same with the empty elements nested 1,024 to a parent (the importer table's corrupt-file row). */
export function lyingZipNested(): Uint8Array {
  const chars = 16_000_000;
  const level = `<N>${"<E/>".repeat(1024)}`;
  const levels = Math.floor((chars - 13) / (level.length + 4));
  return lyingGp7(`<GPIF>${level.repeat(levels)}${"</N>".repeat(levels)}</GPIF>`, 11);
}

// ---------------------------------------------------------------------------
// GPX

/** A 20 MiB `BCFS` container whose every aligned int is 1 and every sector a file entry: alphaTab's sector walk is quadratic in it (review 3 H9, ported). */
export function quadraticBcfs(total: number): Uint8Array {
  const length = total - 4;
  const data = Buffer.alloc(length);
  for (let at = 0; at + 4 <= length; at += 4) data.writeInt32LE(1, at);
  for (let at = 4096; at + 4096 <= length; at += 4096) {
    data.writeInt32LE(2, at);
    data.writeInt32LE(1, at + 140);
  }
  data.writeInt32LE(0, length - 4);
  return new Uint8Array(Buffer.concat([Buffer.from("BCFS", "latin1"), data]));
}

/**
 * A `BCFZ` container of `total` bytes: the header, then copy items with word
 * size 0 (five bits each, `10000`), which write nothing (the importer table's
 * "20 MiB of copy items that write nothing").
 */
export function noProgressBcfz(total: number): Uint8Array {
  const out = Buffer.alloc(total);
  out.write("BCFZ", 0, "latin1");
  out.writeUInt32LE(20 * 1024 * 1024, 4);
  const period = [0x84, 0x21, 0x08, 0x42, 0x10];
  for (let i = 8; i < total; i++) out[i] = period[(i - 8) % 5] as number;
  return new Uint8Array(out);
}

// ---------------------------------------------------------------------------
// MusicXML

/** A MusicXML score of one part whose single measure holds `body`. */
const mxOne = (body: string, attributes = ""): string =>
  `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>` +
  `<part id="P1"><measure number="1"><attributes><divisions>1</divisions>${attributes}</attributes>${body}</measure></part></score-partwise>`;

/** One measure of `notes` bare notes with `lines` wavy lines (review 5 H4, ported). */
export function wavyLines(notes: number, lines: number): string {
  const marks = (type: string, from: number, count: number): string =>
    `<notations><ornaments>${Array.from({ length: count }, (_, k) => `<wavy-line type="${type}" number="${from + k}"/>`).join("")}</ornaments></notations>`;
  const carriers = Math.ceil(lines / 50);
  let body = "";
  for (let i = 0; i < notes; i++) {
    let n = "";
    if (i < carriers) n += marks("start", i * 50, Math.min(50, lines - i * 50));
    const j = i - (notes - carriers);
    if (j >= 0) n += marks("stop", j * 50, Math.min(50, lines - j * 50));
    body += `<note><pitch><step>C</step><octave>4</octave></pitch>${n}</note>`;
  }
  return mxOne(body);
}

/** R5-L4: one note carrying `count` slur starts with distinct numbers. */
export function manySlursOnOneNote(count: number): string {
  const starts = Array.from({ length: count }, (_, i) => `<slur type="start" number="${i}"/>`).join("");
  return mxOne(`<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><notations>${starts}</notations></note>`);
}

/** R5-L1: `aliases` spellings of part id P1, each part holding `voices` voices (no generator in the repo). */
export function partIdAliases(aliases: number, voices: number): string {
  // Alias k uses voice numbers k * voices + 1 up, so the aliases together hold aliases * voices distinct voices.
  const part = (id: string, k: number): string =>
    `<part id="${id}"><measure number="1">${Array.from({ length: voices }, (_, v) => `<note><rest/><duration>1</duration><voice>${k * voices + v + 1}</voice></note><backup><duration>1</duration></backup>`).join("")}</measure></part>`;
  const ids = Array.from({ length: aliases }, (_, k) => `P&#${"0".repeat(k)}49;`);
  return `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>${ids.map(part).join("")}</score-partwise>`;
}

/** R6-L1: a chord of `chord` notes, each note carrying `starts` slur starts (numbered 1), then one note. */
export function chordSpreadSlurs(chord: number, starts: number): string {
  const steps = ["C", "D", "E", "F", "G", "A", "B"];
  const slurs = '<slur type="start" number="1"/>'.repeat(starts);
  let body = "";
  for (let i = 0; i < chord; i++) {
    const step = steps[i % 7] as string;
    const octave = 1 + Math.floor(i / 7);
    body += `<note>${i === 0 ? "" : "<chord/>"}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><notations>${slurs}</notations></note>`;
  }
  body += `<note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration></note>`;
  return mxOne(body);
}

/**
 * R5-L2: `rests` rests (spread over measures of at most 6,000 so the
 * per-measure note cap does not apply), then a backup and `starts`
 * octave-shift starts in the last measure.
 */
export function spanNoteWalk(rests: number, starts: number): string {
  const measure = (n: number, body: string): string => `<measure number="${n}">${n === 1 ? "<attributes><divisions>1</divisions></attributes>" : ""}${body}</measure>`;
  const rest = "<note><rest/><duration>1</duration></note>";
  const full = Math.floor(rests / 6000);
  const measures: string[] = [];
  for (let m = 0; m < full; m++) measures.push(measure(m + 1, rest.repeat(6000)));
  const shifts = Array.from({ length: starts }, (_, i) => `<direction><direction-type><octave-shift type="up" size="8" number="${i}"/></direction-type></direction>`).join("");
  measures.push(measure(full + 1, `${rest.repeat(rests - full * 6000)}<backup><duration>1</duration></backup>${shifts}`));
  return `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list><part id="P1">${measures.join("")}</part></score-partwise>`;
}

/** The importer table's "one part of 64 staves and 3,100 bars": one rest a bar, all on staff 64 (written here). */
export function manyStaves(staves: number, bars: number): string {
  const measure = (n: number): string => `<measure number="${n}">${n === 1 ? `<attributes><divisions>1</divisions><staves>${staves}</staves></attributes>` : ""}<note><rest/><duration>4</duration><staff>${staves}</staff></note></measure>`;
  return (
    `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>` +
    `<part id="P1">${Array.from({ length: bars }, (_, b) => measure(b + 1)).join("")}</part></score-partwise>`
  );
}

/**
 * The densest MusicXML the importer lets through: `first` notes in the first
 * measure (8,192 is the per-measure cap) and `second` in the second, guitar
 * pitches, one beat each, under the 1,048,576 character cap (written here).
 */
export function denseMusicXml(first: number, second: number): string {
  const steps = ["E", "F", "G", "A", "B", "C", "D"];
  const note = (i: number): string => `<note><pitch><step>${steps[i % 7]}</step><octave>${3 + (Math.floor(i / 7) % 3)}</octave></pitch><duration>1</duration></note>`;
  const notes = (count: number, from: number): string => Array.from({ length: count }, (_, i) => note(from + i)).join("");
  return (
    `<?xml version="1.0"?><score-partwise><part-list><score-part id="P1"><part-name>a</part-name></score-part></part-list>` +
    `<part id="P1"><measure number="1"><attributes><divisions>32</divisions></attributes>${notes(first, 0)}</measure>` +
    `<measure number="2">${notes(second, first)}</measure></part></score-partwise>`
  );
}

// ---------------------------------------------------------------------------
// alphaTex

/** alphaTex of `bytes` bytes at most: 16 sixteenth notes a bar, one string and fret a beat (written here). */
export function alphaTexFilled(bytes: number): string {
  const head = "\\title x\n.\n";
  const bar = `${Array.from({ length: 16 }, (_, i) => `${i % 12}.${1 + (i % 6)}.16`).join(" ")} |\n`;
  return head + bar.repeat(Math.floor((bytes - head.length) / bar.length));
}

// ---------------------------------------------------------------------------
// Guitar Pro 3

/**
 * A minimal Guitar Pro 3.00 file (ported): `tracks` six-string tracks, `bars`
 * bars, each voice holding `beats` beats. With `tempos`, every beat carries a
 * mix table change with its own tempo (R5-L3: alphaTab scans the master bar's
 * tempo automations once per tempo beat), extended here.
 */
export function gp3(bars: number, tracks: number, beats: number, tempos = false): Uint8Array {
  const out: number[] = [];
  const u8 = (v: number): void => {
    out.push(v & 255);
  };
  const i32 = (v: number): void => {
    for (let k = 0; k < 4; k++) u8(v >> (8 * k));
  };
  const padded = (s: string, size: number): void => {
    u8(s.length);
    for (let k = 0; k < size; k++) u8(k < s.length ? s.charCodeAt(k) : 0);
  };
  padded("FICHIER GUITAR PRO v3.00", 30);
  for (let k = 0; k < 8; k++) {
    i32(1);
    u8(0);
  }
  i32(0);
  u8(0);
  i32(120);
  i32(0);
  for (let k = 0; k < 64 * 12; k++) u8(0);
  i32(bars);
  i32(tracks);
  for (let b = 0; b < bars; b++) u8(0);
  for (let t = 0; t < tracks; t++) {
    u8(0);
    padded("t", 40);
    i32(6);
    for (let k = 0; k < 7; k++) i32(40 + k);
    for (const v of [1, 1, 2, 24, 0]) i32(v);
    for (let k = 0; k < 4; k++) u8(0);
  }
  let tempo = 40;
  for (let b = 0; b < bars; b++) {
    for (let t = 0; t < tracks; t++) {
      i32(beats);
      for (let k = 0; k < beats; k++) {
        if (tempos) {
          u8(0x10); // flags: mix table change
          u8(0); // duration: quarter
          for (let m = 0; m < 7; m++) u8(0xff); // instrument, volume, balance, chorus, reverb, phaser, tremolo: unchanged
          i32(tempo++); // a tempo no other beat has
          u8(0); // tempo transition duration
          u8(0); // string flags: no notes
        } else {
          u8(0);
          u8(0);
          u8(0);
        }
      }
    }
  }
  return new Uint8Array(out);
}

/**
 * A Guitar Pro 3.00 file with a note on every beat (written here): `tracks`
 * six-string tracks of `bars` bars of `beats` sixteenth notes (the first bar
 * sets the time signature to `beats`/16), each note carrying a dynamic and both
 * fingerings so that a beat takes nine bytes.
 */
export function gp3Notes(bars: number, tracks: number, beats: number): Uint8Array {
  const out: number[] = [];
  const u8 = (v: number): void => {
    out.push(v & 255);
  };
  const i32 = (v: number): void => {
    for (let k = 0; k < 4; k++) u8(v >> (8 * k));
  };
  const padded = (s: string, size: number): void => {
    u8(s.length);
    for (let k = 0; k < size; k++) u8(k < s.length ? s.charCodeAt(k) : 0);
  };
  padded("FICHIER GUITAR PRO v3.00", 30);
  for (let k = 0; k < 8; k++) {
    i32(1);
    u8(0);
  }
  i32(0);
  u8(0);
  i32(120);
  i32(0);
  for (let k = 0; k < 64 * 12; k++) u8(0);
  i32(bars);
  i32(tracks);
  for (let b = 0; b < bars; b++) {
    if (b === 0) {
      u8(0x03); // numerator and denominator follow
      u8(beats);
      u8(16);
    } else u8(0);
  }
  for (let t = 0; t < tracks; t++) {
    u8(0);
    padded("t", 40);
    i32(6);
    for (let k = 0; k < 7; k++) i32(40 + k);
    for (const v of [1, 1, 2, 24, 0]) i32(v);
    for (let k = 0; k < 4; k++) u8(0);
  }
  let n = 0;
  for (let b = 0; b < bars; b++) {
    for (let t = 0; t < tracks; t++) {
      i32(beats);
      for (let k = 0; k < beats; k++, n++) {
        u8(0); // beat flags
        u8(2); // duration: sixteenth
        u8(1 << (6 - (n % 6))); // one string
        u8(0xb0); // note flags: note type and fret, dynamic, fingering
        u8(1); // normal note
        u8(6); // dynamic
        u8(n % 13); // fret
        u8(1 + (n % 4)); // left finger
        u8(1 + (n % 4)); // right finger
      }
    }
  }
  return new Uint8Array(out);
}

// ---------------------------------------------------------------------------
// The shapes

/** One shape the harness is measured against. */
export interface HostileShape {
  /** Review number and finding, for example `R5-H1`. */
  id: string;
  group: "refused" | "accepted";
  description: string;
  filename: string;
  build(): Uint8Array;
}

/** Every shape of the WP-44 brief (both groups). */
export const HOSTILE_SHAPES: readonly HostileShape[] = [
  {
    id: "R5-H1",
    group: "refused",
    description: "drum kit, 3,000 articulations under <Name>, 3,000 notes",
    filename: "r5-h1.gp",
    build: () => percussionGpif({ articulations: 3000, notes: 3000, underName: true }),
  },
  {
    id: "R5-H2",
    group: "refused",
    description: "drum kit, 256 articulations, 3,000 notes, a 1,000,000 random character element name",
    filename: "r5-h2.gp",
    build: () => percussionGpif({ articulations: 256, notes: 3000, name: randomText(1_000_000) }),
  },
  {
    id: "R5-H3",
    group: "refused",
    description: "GPIF, one beat with 50,000 Whammy elements referenced 400 times",
    filename: "r5-h3.gp",
    build: () => whammyGpif(1, 50000, 400),
  },
  {
    id: "R5-H4a",
    group: "refused",
    description: "MusicXML, 7,000 notes under 6,000 wavy lines",
    filename: "r5-h4a.musicxml",
    build: () => bytesOf(wavyLines(7000, 6000)),
  },
  {
    id: "R5-H4b",
    group: "refused",
    description: "MusicXML, 9,000 notes under 4,500 wavy lines",
    filename: "r5-h4b.musicxml",
    build: () => bytesOf(wavyLines(9000, 4500)),
  },
  {
    id: "R5-L4",
    group: "refused",
    description: "MusicXML, one note with 30,000 slur starts",
    filename: "r5-l4.musicxml",
    build: () => bytesOf(manySlursOnOneNote(30000)),
  },
  {
    id: "R5-L1",
    group: "refused",
    description: "MusicXML, 48 aliases of one part id x 64 voices",
    filename: "r5-l1.musicxml",
    build: () => bytesOf(partIdAliases(48, 64)),
  },
  {
    id: "R6-ZIP-FLAT",
    group: "refused",
    description: "GP7 zip, 11 entries understating 20 MiB each, then a stored 16 M-character GPIF of empty elements",
    filename: "r6-zip-flat.gp",
    build: lyingZipFlat,
  },
  {
    id: "R6-ZIP-NEST",
    group: "refused",
    description: "GP7 zip, the same with the empty elements nested 1,024 to a parent",
    filename: "r6-zip-nest.gp",
    build: lyingZipNested,
  },
  {
    id: "R6-GPX-BCFS",
    group: "refused",
    description: "GPX (BCFS), 20 MiB whose sector walk is quadratic",
    filename: "r6-gpx-bcfs.gpx",
    build: () => quadraticBcfs(20 * 1024 * 1024),
  },
  {
    id: "R6-GPX-BCFZ",
    group: "refused",
    description: "GPX (BCFZ), 20 MiB of copy items that write nothing",
    filename: "r6-gpx-bcfz.gpx",
    build: () => noProgressBcfz(20 * 1024 * 1024),
  },
  {
    id: "ATEX-OVER",
    group: "refused",
    description: "alphaTex, one byte over the 64 KB cap",
    filename: "atex-over.atex",
    build: () => bytesOf(`${alphaTexFilled(64 * 1024)}${" ".repeat(64 * 1024 + 1 - alphaTexFilled(64 * 1024).length)}`),
  },
  {
    id: "R6-L1",
    group: "accepted",
    description: "MusicXML, a chord of 30 notes each with 1,000 slur starts",
    filename: "r6-l1.musicxml",
    build: () => bytesOf(chordSpreadSlurs(30, 1000)),
  },
  {
    id: "R5-L2",
    group: "accepted",
    description: "MusicXML, 20,000 rests, a backup, 2,000 octave-shift starts",
    filename: "r5-l2.musicxml",
    build: () => bytesOf(spanNoteWalk(20000, 2000)),
  },
  {
    id: "R5-L3",
    group: "accepted",
    description: "Guitar Pro 3, 20 bars x 64 tracks x 100 beats, every beat its own tempo",
    filename: "r5-l3.gp3",
    build: () => gp3(20, 64, 100, true),
  },
  {
    id: "R6-MEM1",
    group: "accepted",
    description: "GPIF, 2,000 beat definitions with 2 Whammy each, 200,000 references",
    filename: "r6-mem1.gp",
    build: () => whammyGpif(2000, 2, 200000),
  },
  {
    id: "R6-MEM2",
    group: "accepted",
    description: "drum kit, 256 articulations, 199,000 notes, a 256 character name",
    filename: "r6-mem2.gp",
    build: () => percussionGpif({ articulations: 256, notes: 199000, name: "n".repeat(256) }),
  },
  {
    id: "R6-MEM3",
    group: "accepted",
    description: "GPIF, 200,000 beat references, 80,000 tempo automations",
    filename: "r6-mem3.gp",
    build: () => tempoAutomationGpif(200000, 80000),
  },
  {
    id: "R6-GP7-BEATS",
    group: "accepted",
    description: "GP7, one track, 1,990 bars of 100 beats (199,000 beats), 36,000 notes",
    filename: "r6-gp7-beats.gp",
    build: () => beatsAndNotesGpif(1990, 100, 36000),
  },
  {
    id: "R6-GP7-LYRICS",
    group: "accepted",
    description: "GP7, 200,000 beats (200,000 notes) over 2,000 definitions, 16 lyric lines of 900,000 characters, 3,000 tempo automations",
    filename: "r6-gp7-lyrics.gp",
    build: () => lyricLinesGpif(200000, 2000, 16, 900000, 3000),
  },
  {
    id: "R4-MX64",
    group: "accepted",
    description: "MusicXML, one part of 64 staves and 3,100 bars, one rest a bar on staff 64",
    filename: "r4-mx64.musicxml",
    build: () => bytesOf(manyStaves(64, 3100)),
  },
  {
    id: "ATEX-CAP",
    group: "accepted",
    description: "alphaTex filled to the 64 KB cap (9,024 sixteenth notes)",
    filename: "atex-cap.atex",
    build: () => bytesOf(alphaTexFilled(64 * 1024)),
  },
  {
    id: "DENSE-MX",
    group: "accepted",
    description: "MusicXML at the per-measure cap: 8,192 notes in one measure, 4,000 in the next (12,192 notes, 1 MB)",
    filename: "dense-mx.musicxml",
    build: () => bytesOf(denseMusicXml(8192, 4000)),
  },
  {
    id: "DENSE-GP3",
    group: "accepted",
    description: "Guitar Pro 3, 2 tracks x 990 bars x 100 sixteenth notes, a note with dynamic and fingerings on every beat (1.8 MB)",
    filename: "dense-gp3.gp3",
    build: () => gp3Notes(990, 2, 100),
  },
];
