/**
 * A fingerprint of a file's bytes, to tell that a file is already in the Library (UX-13c). Plain script: `crypto.subtle`
 * is not there on a page served over http from the LAN address, which is not a secure context. It is not a defense
 * against anyone: it only has to tell two files of a player's own from each other, so it is fast and 64 bits wide, and
 * the byte length goes beside it.
 */

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, "0");

/** The last mixing of a 32-bit lane (the finalizer of MurmurHash3). */
function finish(h: number): number {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  x ^= x >>> 16;
  return x >>> 0;
}

/**
 * `"<length in hex>-<16 hex digits>"`. Two lanes read the same bytes: the first is FNV-1a, in which one changed byte
 * always changes the result; the second multiplies and folds, so that the two do not fail on the same pairs of files.
 */
export function hashBytes(bytes: Uint8Array): string {
  const n = bytes.length;
  let a = 0x811c9dc5;
  let b = (0x9e3779b9 ^ n) | 0;
  for (let i = 0; i < n; i++) {
    const c = bytes[i] ?? 0;
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  return `${n.toString(16)}-${hex8(finish(a ^ n))}${hex8(finish(b + Math.imul(n, 0x27d4eb2f)))}`;
}

/** How many bytes the hashed file had; NaN for text that is not a hash. */
export function sizeOfHash(hash: string): number {
  const m = /^([0-9a-f]+)-[0-9a-f]{16}$/.exec(hash);
  return m?.[1] === undefined ? Number.NaN : Number.parseInt(m[1], 16);
}
