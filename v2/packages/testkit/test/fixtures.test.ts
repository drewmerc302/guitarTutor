import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixturesDir, listFixtures, loadFixture, loadRealFixture } from "../src/index";

let dir: string;

const write = (rel: string, content: string | Uint8Array): void => {
  const full = join(dir, rel);
  mkdirSync(join(full, ".."), { recursive: true });
  writeFileSync(full, content);
};

const instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };
const expected = {
  ppq: 960,
  instrument,
  tempo: [{ tick: 0, bpm: 120, seconds: 0 }],
  bars: [],
  events: [],
};
const meta = { name: "alpha", description: "d", features: ["bend"], track: 0, frames: [{ tick: 0, why: "start" }] };

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "gt-fixtures-"));
  write("alpha/source.atex", "\\title x\n.\n3.3 |");
  write("alpha/meta.json", JSON.stringify(meta));
  write("alpha/expected.events.json", JSON.stringify(expected));
  write("alpha/expected.fingering.json", JSON.stringify({ events: [{ id: "0/3", finger: 1 }] }));
  write("beta/source.atex", "x");
  write("beta/meta.json", JSON.stringify({ ...meta, name: "beta" }));
  write("beta/expected.events.json", JSON.stringify(expected));
  write("real/source.atex", "ignored");
  write("real/song.gp", new Uint8Array([1, 2, 3]));
  write("notafixture/readme.txt", "nope");
  write("broken/source.atex", "x");
  write("broken/meta.json", "{not json");
  write("broken/expected.events.json", JSON.stringify(expected));
  write("nometa/source.atex", "x");
  write("nometa/expected.events.json", JSON.stringify(expected));
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("fixturesDir", () => {
  it("defaults to the absolute v2/fixtures directory", () => {
    const d = fixturesDir();
    expect(d.startsWith("/")).toBe(true);
    expect(d.endsWith("/v2/fixtures")).toBe(true);
  });
  it("is overridden by an argument", () => {
    expect(fixturesDir("/some/where")).toBe("/some/where");
  });
  it("is overridden by GT_FIXTURES_DIR", () => {
    const prev = process.env["GT_FIXTURES_DIR"];
    process.env["GT_FIXTURES_DIR"] = "/from/env";
    try {
      expect(fixturesDir()).toBe("/from/env");
      expect(fixturesDir("/arg")).toBe("/arg");
    } finally {
      if (prev === undefined) delete process.env["GT_FIXTURES_DIR"];
      else process.env["GT_FIXTURES_DIR"] = prev;
    }
  });
});

describe("listFixtures", () => {
  it("lists sorted folders with source.atex and skips real", () => {
    expect(listFixtures(dir)).toEqual(["alpha", "beta", "broken", "nometa"]);
  });
});

describe("loadFixture", () => {
  it("loads source, meta, expected and optional files", () => {
    const f = loadFixture("alpha", dir);
    expect(f.name).toBe("alpha");
    expect(f.source).toContain("\\title x");
    expect(f.meta.features).toEqual(["bend"]);
    expect(f.expected.ppq).toBe(960);
    expect(f.fingering?.events[0]?.finger).toBe(1);
    expect(f.lens).toBeUndefined();
  });
  it("leaves optional files undefined when absent", () => {
    const f = loadFixture("beta", dir);
    expect(f.fingering).toBeUndefined();
    expect(f.lens).toBeUndefined();
  });
  it("names the fixture and file when one is missing", () => {
    expect(() => loadFixture("nometa", dir)).toThrow(/nometa.*meta\.json/s);
    expect(() => loadFixture("ghost", dir)).toThrow(/ghost/);
  });
  it("names the fixture and file when JSON is malformed", () => {
    expect(() => loadFixture("broken", dir)).toThrow(/broken.*meta\.json/s);
  });
});

describe("loadRealFixture", () => {
  it("returns bytes when present and null when absent", () => {
    expect(Array.from(loadRealFixture("song.gp", dir) ?? [])).toEqual([1, 2, 3]);
    expect(loadRealFixture("missing.gp", dir)).toBeNull();
  });
});
