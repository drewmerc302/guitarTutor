import { describe, expect, it } from "vitest";
import { DETAIL_MAX_CHARS, MAX_FILE_BYTES, NAME_MAX_CHARS, clipText } from "../../src/session/host/protocol";

/** U+202E RIGHT-TO-LEFT OVERRIDE, built from its code point so the source holds no bidi character. */
const RLO = String.fromCharCode(0x202e);

describe("clipText", () => {
  it("strips a right-to-left override so a file name cannot spoof its extension", () => {
    expect(clipText(`evil${RLO}fdp.gp`, NAME_MAX_CHARS)).toBe("evilfdp.gp");
  });

  it("strips every bidi and format control, C0 and C1 controls, and keeps ordinary text", () => {
    const bidi = String.fromCharCode(0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f);
    const c0c1 = "\u0000\u0007\u001B\u007F\u0085\u009F";
    expect(clipText(`a${bidi}b${c0c1}c d-é`, 100)).toBe("abc d-é");
  });

  it("leaves a short clean string alone", () => {
    expect(clipText("blues-12bar-bm.atex", NAME_MAX_CHARS)).toBe("blues-12bar-bm.atex");
  });

  it("clips a long string to at most the limit, ending in an ellipsis", () => {
    const clipped = clipText("x".repeat(1000), DETAIL_MAX_CHARS);
    expect([...clipped]).toHaveLength(DETAIL_MAX_CHARS);
    expect(clipped.endsWith("…")).toBe(true);
  });

  it("does not split a surrogate pair when it clips", () => {
    const clipped = clipText("😀".repeat(50), 10);
    expect([...clipped]).toHaveLength(10);
    expect(clipped).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });

  it("applies the limit after stripping, so controls do not use it up", () => {
    expect(clipText(`${RLO}${"y".repeat(10)}`, 10)).toBe("y".repeat(10));
  });
});

describe("limits", () => {
  it("the size cap mirrors the importer's default (20 MiB)", () => {
    expect(MAX_FILE_BYTES).toBe(20 * 1024 * 1024);
  });
});
