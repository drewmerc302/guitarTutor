/**
 * A bounded reader for a zip archive's central directory (PKWARE APPNOTE sections 4.3.12 and
 * 4.3.16): entry names and declared sizes, read before alphaTab inflates anything. Used for
 * format detection (entry names, never the file body) and for the decompression caps.
 * Knows nothing about alphaTab.
 */

/**
 * Most entries a zip may hold: 1,000 (a real-corpus maximum of 41: Guitar Pro 8 files carry
 * one entry per audio asset). The adapter applies the same cap to the entries alphaTab
 * actually reads; what they inflate to is bounded by {@link MAX_INFLATED_BYTES}.
 */
export const MAX_ZIP_ENTRIES = 1_000;

/**
 * alphaTab's own decoding limit (`importer.maxDecodingBufferSize`): the most one zip entry,
 * a GPX container or one binary string may decode to, by its real output: 20 MiB. The lead's
 * starting figure was 16 MB; real Guitar Pro 8 files under the 20 MiB file cap hold audio
 * assets of up to 20.9 MB (19.9 MiB) in one entry, so the limit must be the file cap.
 */
export const DECODE_BUFFER_BYTES = 20 * 1024 * 1024;

/**
 * Most data alphaTab may inflate from one zip, by the guard's running bound (see
 * `inflateBound`): 256 MiB. alphaTab inflates every entry it finds and keeps them all in
 * memory; across a 1,858-file real corpus the bound peaked at 164 MB.
 */
export const MAX_INFLATED_BYTES = 256 * 1024 * 1024;

/** Highest ratio a deflate stream can reach (258 bytes from 2 bits is 1,032 to 1), rounded up. */
export const DEFLATE_MAX_RATIO = 1_100;

/**
 * Upper bound of what one zip entry inflates to, from what alphaTab's reader actually did: a
 * stored entry (method 0) is read as exactly its local header's size; a deflated one cannot
 * exceed {@link DEFLATE_MAX_RATIO} times the bytes its stream took (`consumed`, measured as
 * the reader's position moved, which over-counts by the next header), plus one block of
 * slack, nor the decoding limit.
 */
export function inflateBound(method: number, localSize: number, consumed: number): number {
  if (method === 0) return localSize;
  return Math.min(DECODE_BUFFER_BYTES, DEFLATE_MAX_RATIO * Math.max(0, consumed) + 65_536);
}

/** Longest entry name, in bytes. */
export const MAX_ZIP_NAME_BYTES = 1_024;

/** Most bytes all entries together may declare once decompressed: 64 MB. */
export const MAX_UNCOMPRESSED_BYTES = 64 * 1024 * 1024;

/** Highest declared compression ratio (uncompressed to compressed) of one entry: 200 to 1. */
export const MAX_COMPRESSION_RATIO = 200;

/**
 * The ratio cap applies to entries declaring at least 64 KB uncompressed: a tiny, highly
 * compressible entry (an empty settings file) can exceed 200 to 1 legitimately and expands to
 * almost nothing.
 */
export const RATIO_FLOOR_BYTES = 64 * 1024;

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const EOCD_SIZE = 22;
const CENTRAL_HEADER_SIZE = 46;
const MAX_COMMENT = 0xffff;

/** One central-directory entry. `name` is the raw name bytes as Latin-1 (exact for ASCII). */
export interface ZipEntryInfo {
  name: string;
  compressedSize: number;
  uncompressedSize: number;
}

/** What the central directory says, or why it cannot be used. */
export type ZipDirectory =
  | { kind: "ok"; entries: ZipEntryInfo[] }
  | { kind: "too-complex"; message: string }
  | { kind: "corrupt" };

/**
 * Reads the End Of Central Directory record (searched backwards over the last 64 KB plus 22
 * bytes, the most a trailing comment allows) and the central directory it points to, and
 * applies the caps: at most {@link MAX_ZIP_ENTRIES} entries (counted by walking the
 * directory's headers, never taken from the record's count, which must then agree), names
 * of at most {@link MAX_ZIP_NAME_BYTES} bytes, no entry declaring more than
 * {@link DECODE_BUFFER_BYTES} uncompressed, a sum of declared uncompressed sizes of at most
 * {@link MAX_UNCOMPRESSED_BYTES}, and no entry of {@link RATIO_FLOOR_BYTES} or more declaring
 * a ratio above {@link MAX_COMPRESSION_RATIO} to 1. ZIP64 markers (a count of 0xFFFF or a size
 * or offset of 0xFFFFFFFF) mean an archive past those caps, so they are `too-complex`. A
 * missing or inconsistent directory (a truncated file, a multi-disk archive) is `corrupt`.
 * With `checkSizes` false (format detection) only the entry-count and name caps apply, so
 * the names of a size bomb are still listed and the import can report it as `too-complex`.
 *
 * Declared sizes can lie: nothing here inflates the data, and the inflater stops only at
 * {@link DECODE_BUFFER_BYTES} per entry, not at the declared size. These caps stop honest
 * bombs and cheap tricks; a lying archive is bounded while alphaTab reads it by the guard's
 * running bound ({@link MAX_INFLATED_BYTES} plus one entry), and the host still runs
 * `importScore` in a memory-limited worker.
 * Cost is bounded by the entry cap, never by the archive size.
 */
export function readZipDirectory(bytes: Uint8Array, checkSizes = true): ZipDirectory {
  const eocd = findEocd(bytes);
  if (eocd < 0) return { kind: "corrupt" };
  const disk = u16(bytes, eocd + 4);
  const cdDisk = u16(bytes, eocd + 6);
  const onDisk = u16(bytes, eocd + 8);
  const count = u16(bytes, eocd + 10);
  const cdSize = u32(bytes, eocd + 12);
  const cdOffset = u32(bytes, eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    // A ZIP64 directory's real location and count are elsewhere: not readable here.
    return { kind: "too-complex", message: "the zip uses ZIP64 sizes, beyond the decompression cap" };
  }
  if (disk !== 0 || cdDisk !== 0 || onDisk !== count) return { kind: "corrupt" };
  const end = cdOffset + cdSize;
  if (end > eocd) return { kind: "corrupt" };

  const entries: ZipEntryInfo[] = [];
  let total = 0;
  let p = cdOffset;
  while (p < end) {
    if (p + CENTRAL_HEADER_SIZE > end || u32(bytes, p) !== CENTRAL_SIGNATURE) return { kind: "corrupt" };
    if (entries.length === MAX_ZIP_ENTRIES) {
      return { kind: "too-complex", message: `the zip holds more than ${MAX_ZIP_ENTRIES} entries (the entry cap)` };
    }
    const compressedSize = u32(bytes, p + 20);
    const uncompressedSize = u32(bytes, p + 24);
    const nameLength = u16(bytes, p + 28);
    const extraLength = u16(bytes, p + 30);
    const commentLength = u16(bytes, p + 32);
    if (nameLength > MAX_ZIP_NAME_BYTES) {
      return { kind: "too-complex", message: `a zip entry name is ${nameLength} bytes, more than the ${MAX_ZIP_NAME_BYTES}-byte cap` };
    }
    const nameAt = p + CENTRAL_HEADER_SIZE;
    p = nameAt + nameLength + extraLength + commentLength;
    if (p > end) return { kind: "corrupt" };
    entries.push({ name: latin1(bytes, nameAt, nameLength), compressedSize, uncompressedSize });
    if (!checkSizes) continue;
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      return { kind: "too-complex", message: "the zip uses ZIP64 sizes, beyond the decompression cap" };
    }
    if (uncompressedSize > DECODE_BUFFER_BYTES) {
      return { kind: "too-complex", message: `a zip entry declares more than ${DECODE_BUFFER_BYTES} bytes once decompressed (the decoding limit)` };
    }
    total += uncompressedSize;
    if (total > MAX_UNCOMPRESSED_BYTES) {
      return {
        kind: "too-complex",
        message: `the zip declares more than ${MAX_UNCOMPRESSED_BYTES} bytes once decompressed (the decompression cap)`,
      };
    }
    if (uncompressedSize >= RATIO_FLOOR_BYTES && (compressedSize === 0 || uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO)) {
      return {
        kind: "too-complex",
        message: `a zip entry declares a compression ratio above ${MAX_COMPRESSION_RATIO} to 1 (the decompression cap)`,
      };
    }
  }
  if (entries.length !== count) return { kind: "corrupt" };
  return { kind: "ok", entries };
}

/** Offset of the End Of Central Directory record whose comment ends the file, or -1. */
function findEocd(bytes: Uint8Array): number {
  const last = bytes.length - EOCD_SIZE;
  const stop = Math.max(0, last - MAX_COMMENT);
  for (let i = last; i >= stop; i--) {
    if (bytes[i] !== 0x50 || u32(bytes, i) !== EOCD_SIGNATURE) continue;
    if (i + EOCD_SIZE + u16(bytes, i + 20) === bytes.length) return i;
  }
  return -1;
}

function u16(bytes: Uint8Array, at: number): number {
  return (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8);
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) | ((bytes[at + 2] ?? 0) << 16) | ((bytes[at + 3] ?? 0) << 24)) >>> 0;
}

function latin1(bytes: Uint8Array, at: number, length: number): string {
  let s = "";
  for (let k = 0; k < length; k++) s += String.fromCharCode(bytes[at + k] ?? 0);
  return s;
}
