import { describe, expect, it } from "vitest";
import { hashBytes, sizeOfHash } from "../../src/session/hash";

const bytes = (n: number, seed = 7): Uint8Array => {
  const out = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1103515245) + 12345) >>> 0;
    out[i] = x >>> 24;
  }
  return out;
};

/** The hash of a file's bytes (UX-13c): plain script, no `crypto.subtle`, which a page on the LAN address over http does not have. */
describe("hashBytes", () => {
  it("is the same for the same bytes, whatever holds them", () => {
    const a = bytes(5000);
    const copy = new Uint8Array(a);
    const inside = new Uint8Array(new Uint8Array([9, 9, ...a, 9]).buffer, 2, a.length);
    expect(hashBytes(copy)).toBe(hashBytes(a));
    expect(hashBytes(inside)).toBe(hashBytes(a));
  });

  it("differs when one byte changes, at the start, in the middle and at the end", () => {
    for (const size of [1, 2, 3, 4, 5, 7, 8, 9, 100, 4093, 65_536]) {
      const a = bytes(size);
      for (const at of new Set([0, Math.floor(size / 2), size - 1])) {
        const b = new Uint8Array(a);
        b[at] = (b[at] ?? 0) ^ 1;
        expect(hashBytes(b), `size ${String(size)}, byte ${String(at)}`).not.toBe(hashBytes(a));
      }
    }
  });

  it("differs when the bytes are moved or the length changes", () => {
    expect(hashBytes(new Uint8Array([1, 2]))).not.toBe(hashBytes(new Uint8Array([2, 1])));
    expect(hashBytes(new Uint8Array([]))).not.toBe(hashBytes(new Uint8Array([0])));
    expect(hashBytes(new Uint8Array([0]))).not.toBe(hashBytes(new Uint8Array([0, 0])));
    expect(hashBytes(new Uint8Array(1000))).not.toBe(hashBytes(new Uint8Array(1001)));
  });

  it("is 64 bits with the byte length beside it, in text that is safe to store", () => {
    const h = hashBytes(bytes(1234));
    expect(h).toMatch(/^[0-9a-f]+-[0-9a-f]{16}$/);
    expect(sizeOfHash(h)).toBe(1234);
    expect(sizeOfHash(hashBytes(new Uint8Array()))).toBe(0);
    expect(sizeOfHash("not a hash")).toBeNaN();
  });

  it("does not need crypto.subtle", () => {
    const real = Object.getOwnPropertyDescriptor(globalThis, "crypto");
    Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true });
    try {
      expect(hashBytes(bytes(10))).toMatch(/-/);
    } finally {
      if (real !== undefined) Object.defineProperty(globalThis, "crypto", real);
    }
  });

  it("gives few collisions over many near-alike inputs", () => {
    const seen = new Set<string>();
    const base = bytes(64);
    for (let i = 0; i < 64; i++) {
      for (let bit = 0; bit < 8; bit++) {
        const b = new Uint8Array(base);
        b[i] = (b[i] ?? 0) ^ (1 << bit);
        seen.add(hashBytes(b));
      }
    }
    expect(seen.size).toBe(512);
  });
});
