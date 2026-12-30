/**
 * The box a saved copy is kept in (`copy.ts`): a plain zip whose files are stored as they are, not pressed, since songs
 * mostly are already. Any zip program opens it. Only what this app wrote is read back: a file that is not such a zip, is
 * cut short or has a byte changed gives nothing at all.
 */

export interface ZipFile {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const LOCAL_SIZE = 30;
const CENTRAL_SIZE = 46;
const END_SIZE = 22;
/** The names are UTF-8. */
const UTF8 = 0x0800;
/** 1 January 1980, the first day a zip can name. */
const NO_DATE = 0x21;
/** The most files the format counts. */
const MAX_FILES = 0xfffe;

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) === 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});

function crcOf(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (c >>> 8) ^ (TABLE[(c ^ byte) & 0xff] ?? 0);
  return (c ^ 0xffffffff) >>> 0;
}

/** The files in one, in their order. */
export function zipOf(files: readonly ZipFile[]): Uint8Array<ArrayBuffer> {
  if (files.length > MAX_FILES) throw new RangeError("too many files for a zip");
  const made = files.map(({ name, bytes }) => ({ name: new TextEncoder().encode(name), bytes, crc: crcOf(bytes) }));
  const directory = made.reduce((n, f) => n + CENTRAL_SIZE + f.name.length, 0);
  const body = made.reduce((n, f) => n + LOCAL_SIZE + f.name.length + f.bytes.length, 0);
  const out = new Uint8Array(body + directory + END_SIZE);
  const view = new DataView(out.buffer);
  /** What the two headers of a file have in common, from the version on. */
  const shared = (at: number, f: (typeof made)[number]): void => {
    view.setUint16(at, 20, true);
    view.setUint16(at + 2, UTF8, true);
    view.setUint16(at + 8, NO_DATE, true);
    view.setUint32(at + 10, f.crc, true);
    view.setUint32(at + 14, f.bytes.length, true);
    view.setUint32(at + 18, f.bytes.length, true);
    view.setUint16(at + 22, f.name.length, true);
  };
  let at = 0;
  let entry = body;
  for (const f of made) {
    view.setUint32(entry, CENTRAL, true);
    view.setUint16(entry + 4, 20, true);
    shared(entry + 6, f);
    view.setUint32(entry + 42, at, true);
    out.set(f.name, entry + CENTRAL_SIZE);
    entry += CENTRAL_SIZE + f.name.length;

    view.setUint32(at, LOCAL, true);
    shared(at + 4, f);
    out.set(f.name, at + LOCAL_SIZE);
    out.set(f.bytes, at + LOCAL_SIZE + f.name.length);
    at += LOCAL_SIZE + f.name.length + f.bytes.length;
  }
  view.setUint32(entry, END, true);
  view.setUint16(entry + 8, made.length, true);
  view.setUint16(entry + 10, made.length, true);
  view.setUint32(entry + 12, directory, true);
  view.setUint32(entry + 16, body, true);
  return out;
}

/** The sizes and the sum of a file follow it instead of standing before it. */
const SIZES_AFTER = 0x0008;

/**
 * The audio in a Guitar Pro file (7 and later): the recording of the song that it can play along with. The app never
 * plays it, and it is nearly all of such a file.
 */
const AUDIO = /^Content\/Assets\/.+\.(?:mp3|wav|ogg|flac|m4a|aac|aiff?|wma)$/i;

/**
 * A Guitar Pro file without the audio in it; everything else is copied as it stands, still pressed. A file of another
 * kind, one without audio and one that is not quite a plain zip come back as they are.
 */
export function withoutAudio(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const end = bytes.length - END_SIZE;
  if (end < 0) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(end, true) !== END) return bytes;
  const count = view.getUint16(end + 10, true);
  const directory = view.getUint32(end + 16, true);
  if (directory + view.getUint32(end + 12, true) !== end) return bytes;
  const parts: { entry: number; entryEnd: number; from: number; to: number }[] = [];
  let entry = directory;
  for (let i = 0; i < count; i++) {
    if (entry + CENTRAL_SIZE > end || view.getUint32(entry, true) !== CENTRAL) return bytes;
    const nameAt = entry + CENTRAL_SIZE;
    const nameEnd = nameAt + view.getUint16(entry + 28, true);
    const entryEnd = nameEnd + view.getUint16(entry + 30, true) + view.getUint16(entry + 32, true);
    const from = view.getUint32(entry + 42, true);
    if (entryEnd > end || from + LOCAL_SIZE > directory || view.getUint32(from, true) !== LOCAL) return bytes;
    const to = from + LOCAL_SIZE + view.getUint16(from + 26, true) + view.getUint16(from + 28, true) + view.getUint32(entry + 20, true);
    if (to > directory) return bytes;
    if (!AUDIO.test(new TextDecoder().decode(bytes.subarray(nameAt, nameEnd)))) parts.push({ entry, entryEnd, from, to });
    entry = entryEnd;
  }
  if (entry !== end || parts.length === count) return bytes;

  const body = parts.reduce((n, p) => n + p.to - p.from, 0);
  const out = new Uint8Array(parts.reduce((n, p) => n + p.entryEnd - p.entry, body) + END_SIZE);
  const made = new DataView(out.buffer);
  let at = 0;
  let listed = body;
  for (const p of parts) {
    out.set(bytes.subarray(p.from, p.to), at);
    out.set(bytes.subarray(p.entry, p.entryEnd), listed);
    // What may have stood after the file is left behind: the sum and the sizes go before it.
    const flags = view.getUint16(p.entry + 8, true) & ~SIZES_AFTER;
    made.setUint16(at + 6, flags, true);
    made.setUint16(listed + 8, flags, true);
    out.set(bytes.subarray(p.entry + 16, p.entry + 28), at + 14);
    made.setUint32(listed + 42, at, true);
    at += p.to - p.from;
    listed += p.entryEnd - p.entry;
  }
  made.setUint32(listed, END, true);
  made.setUint16(listed + 8, parts.length, true);
  made.setUint16(listed + 10, parts.length, true);
  made.setUint32(listed + 12, listed - body, true);
  made.setUint32(listed + 16, body, true);
  return out;
}

/** The name of the first file, read from the start alone; `undefined` when it does not begin as a zip does. */
export function firstName(bytes: Uint8Array): string | undefined {
  if (bytes.length < LOCAL_SIZE) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== LOCAL) return undefined;
  return new TextDecoder().decode(bytes.subarray(LOCAL_SIZE, LOCAL_SIZE + view.getUint16(26, true)));
}

/** The files by name, each with bytes of its own; `undefined` unless every one of them is whole. */
export function filesIn(bytes: Uint8Array): Map<string, Uint8Array<ArrayBuffer>> | undefined {
  const end = bytes.length - END_SIZE;
  if (end < 0) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(end, true) !== END) return undefined;
  const count = view.getUint16(end + 10, true);
  let entry = view.getUint32(end + 16, true);
  if (entry + view.getUint32(end + 12, true) !== end) return undefined;
  const out = new Map<string, Uint8Array<ArrayBuffer>>();
  for (let i = 0; i < count; i++) {
    if (entry + CENTRAL_SIZE > end || view.getUint32(entry, true) !== CENTRAL) return undefined;
    // Stored as it is, or it is not one of ours.
    if (view.getUint16(entry + 10, true) !== 0) return undefined;
    const size = view.getUint32(entry + 24, true);
    const nameSize = view.getUint16(entry + 28, true);
    const nameAt = entry + CENTRAL_SIZE;
    const from = view.getUint32(entry + 42, true) + LOCAL_SIZE + nameSize;
    if (nameAt + nameSize > end || from + size > end) return undefined;
    const name = new TextDecoder().decode(bytes.subarray(nameAt, nameAt + nameSize));
    const file = bytes.slice(from, from + size);
    if (out.has(name) || crcOf(file) !== view.getUint32(entry + 16, true)) return undefined;
    out.set(name, file);
    entry = nameAt + nameSize;
  }
  return entry === end ? out : undefined;
}
