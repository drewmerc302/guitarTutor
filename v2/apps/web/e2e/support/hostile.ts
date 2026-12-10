/**
 * Node-side builders of hostile score files for e2e/harness.spec.ts (WP-44).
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
    const method = spec.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, body);
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(method, 10);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(raw.length, 24);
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
];
