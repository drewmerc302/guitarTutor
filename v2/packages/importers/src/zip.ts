/**
 * A bounded reader for a zip archive's central directory (PKWARE APPNOTE sections 4.3.12 and
 * 4.3.16): entry names and declared sizes, read before alphaTab inflates anything. Used for
 * format detection (entry names, never the file body) and for the decompression caps.
 * Knows nothing about alphaTab.
 */

/** Most entries a zip may declare. */
export const MAX_ZIP_ENTRIES = 10_000;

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
 * applies the caps: at most {@link MAX_ZIP_ENTRIES} entries, names of at most
 * {@link MAX_ZIP_NAME_BYTES} bytes, a sum of declared uncompressed sizes of at most
 * {@link MAX_UNCOMPRESSED_BYTES}, and no entry of {@link RATIO_FLOOR_BYTES} or more declaring
 * a ratio above {@link MAX_COMPRESSION_RATIO} to 1. ZIP64 markers (a count of 0xFFFF or a size
 * or offset of 0xFFFFFFFF) mean an archive past those caps, so they are `too-complex`. A
 * missing or inconsistent directory (a truncated file, a multi-disk archive) is `corrupt`.
 * With `checkSizes` false (format detection) only the entry-count and name caps apply, so
 * the names of a size bomb are still listed and the import can report it as `too-complex`.
 *
 * Declared sizes can lie: nothing here inflates the data, and the inflater does not stop at
 * the declared size. These caps stop honest bombs and cheap tricks; the real containment is
 * the host running `importScore` in a memory-limited worker (contracts `ImportOptions`).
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
  if (count > MAX_ZIP_ENTRIES) {
    return { kind: "too-complex", message: `the zip declares ${count} entries, more than the ${MAX_ZIP_ENTRIES}-entry cap` };
  }
  const end = cdOffset + cdSize;
  if (end > eocd) return { kind: "corrupt" };

  const entries: ZipEntryInfo[] = [];
  let total = 0;
  let p = cdOffset;
  for (let k = 0; k < count; k++) {
    if (p + CENTRAL_HEADER_SIZE > end || u32(bytes, p) !== CENTRAL_SIGNATURE) return { kind: "corrupt" };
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
