import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vitest";
import type { Key } from "@gt/contracts";
import { fixturesDir, listFixtures, loadFixture } from "@gt/testkit";
import { main } from "../src/index.js";

const V2 = fileURLToPath(new URL("../../..", import.meta.url));
const LENS_GOLDEN = join(V2, "packages/lens/test/frame/golden");
const INSPECT_GOLDEN = fileURLToPath(new URL("./golden", import.meta.url));

interface Run {
  code: number;
  out: string;
  err: string;
}

function run(argv: string[]): Run {
  let out = "";
  let err = "";
  const code = main(argv, {
    stdout: (s) => {
      out += s;
    },
    stderr: (s) => {
      err += s;
    },
  });
  return { code, out, err };
}

const sourcePath = (name: string): string => join(fixturesDir(), name, "source.atex");

/** Note text of a key tonic, `B`, `F#`, `Eb`. */
function tonicText(key: Key): string {
  const a = key.tonic.accidental;
  return key.tonic.letter + (a > 0 ? "#".repeat(a) : "b".repeat(-a));
}

describe("CL-1 gt inspect prints the expected report", () => {
  for (const name of listFixtures()) {
    test(`CL-1 inspect ${name}`, () => {
      const r = run(["inspect", sourcePath(name)]);
      expect(r.err).toBe("");
      expect(r.code).toBe(0);

      // Independent of the golden: the report agrees with expected.events.json.
      const { expected, meta } = loadFixture(name);
      expect(r.out).toMatch(/^format: alphatex$/m);
      expect(r.out).toMatch(/^tracks: \d+$/m);
      const trackCount = Number(/^tracks: (\d+)$/m.exec(r.out)?.[1]);
      const trackLines = r.out.split("\n").filter((l) => l.startsWith("track "));
      expect(trackLines).toHaveLength(trackCount);
      expect(trackCount).toBeGreaterThanOrEqual(meta.track + 1);
      expect(r.out).toContain(`bars: ${expected.bars.length}\n`);
      const bpm = expected.tempo[0]?.bpm as number;
      expect(r.out).toContain(`tempo: ${bpm} bpm\n`);
      const line = trackLines[meta.track] as string;
      expect(line).toContain(`strings=${expected.instrument.tuning.length} `);
      expect(line).toContain(` tuning=${expected.instrument.tuning.join(",")} `);
      expect(line).toContain(` capo=${expected.instrument.capo} `);
      expect(r.out).not.toMatch(/^issue error /m);

      // The committed golden text.
      const goldenFile = join(INSPECT_GOLDEN, `${name}.inspect.txt`);
      expect(existsSync(goldenFile), `golden file missing: ${goldenFile}`).toBe(true);
      expect(r.out).toBe(readFileSync(goldenFile, "utf8"));
    });
  }
});

describe("CL-2 gt frames equals the committed golden frames", () => {
  for (const name of listFixtures()) {
    test(`CL-2 frames ${name}`, () => {
      const { meta } = loadFixture(name);
      const ticks = meta.frames.map((f) => f.tick).sort((a, b) => a - b);
      const argv = ["frames", sourcePath(name), "--track", String(meta.track), "--at", ticks.join(","), "--format", "json"];
      if (meta.key !== undefined) argv.push("--key", tonicText(meta.key), meta.key.mode);
      const r = run(argv);
      expect(r.code).toBe(0);
      const golden = ticks.map((t) => readFileSync(join(LENS_GOLDEN, `${name}@${t}.json`), "utf8")).join("");
      expect(r.out === golden).toBe(true);
    });
  }

  test("CL-2 subprocess smoke: bin entry prints the golden frame", () => {
    // Real process, the way `pnpm gt` runs it (tsx loader, cwd v2).
    const p = spawnSync(
      process.execPath,
      ["--import", "tsx", "apps/cli/src/main.ts", "frames", "fixtures/bend-full/source.atex", "--at", "2400", "--format", "json"],
      { cwd: V2, encoding: "utf8" },
    );
    expect(p.status).toBe(0);
    expect(p.stdout).toBe(readFileSync(join(LENS_GOLDEN, "bend-full@2400.json"), "utf8"));
  }, 60_000);
});

describe("CL-3 gt golden --update", () => {
  const tmps: string[] = [];
  afterAll(() => {
    for (const d of tmps) rmSync(d, { recursive: true, force: true });
  });
  const tmp = (): string => {
    const d = mkdtempSync(join(tmpdir(), "gt-golden-"));
    tmps.push(d);
    return d;
  };

  test("CL-3 refuses without a reason (exit 2, nothing written)", () => {
    const out = tmp();
    const r = run(["golden", "--update", "--out", out]);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/reason/i);
    expect(r.out).toBe("");
    expect(readdirSync(out)).toEqual([]);
  });

  test("CL-3 refuses an empty or blank reason", () => {
    const out = tmp();
    expect(run(["golden", "--update", "--reason", "", "--out", out]).code).toBe(2);
    expect(run(["golden", "--update", "--reason", "   ", "--out", out]).code).toBe(2);
    expect(readdirSync(out)).toEqual([]);
  });

  test("CL-3 with a reason regenerates every golden frame byte for byte and writes the message", () => {
    const out = tmp();
    const r = run(["golden", "--update", "--reason", "test run", "--out", out]);
    expect(r.code).toBe(0);
    const committed = readdirSync(LENS_GOLDEN).filter((f) => f.endsWith(".json")).sort();
    const made = readdirSync(out).filter((f) => f.endsWith(".json")).sort();
    expect(made).toEqual(committed);
    for (const f of committed) {
      expect(readFileSync(join(out, f), "utf8") === readFileSync(join(LENS_GOLDEN, f), "utf8"), f).toBe(true);
    }
    const msg = readFileSync(join(out, ".golden-commit-msg"), "utf8");
    expect(msg.startsWith("test(lens): regenerate golden frames\n\nReason: test run\n")).toBe(true);
  }, 120_000);
});

describe("CL-4 ascii neck", () => {
  test("CL-4 bend-full at tick 2400: G string line and trailing note", () => {
    const r = run(["frames", sourcePath("bend-full"), "--at", "2400", "--key", "B", "aeolian"]);
    expect(r.code).toBe(0);
    const lines = r.out.split("\n");
    expect(lines[0]).toBe("tick 2400  bar 1 beat 3.5  B minor pentatonic, box 1 (E shape)");
    const g = lines.find((l) => l.startsWith("G |"));
    expect(g).toBeDefined();
    // Active origin with the bend arrow, the target ghost two frets up, then the note.
    expect(g).toMatch(/^G \|(.{5}\|)+ {3}bend 1\.00 of 2\.00, rising$/);
    expect(g).toContain("|-[4]>|");
    expect(g).toContain("|-(5)-|");
    // The covered marker on string 4 (D) is blank.
    expect(lines.find((l) => l.startsWith("D |"))).toMatch(/-- --\|.*\(1 suppressed\)$/);
    // String 1 on top, string names from the tuning.
    const names = lines.filter((l) => /^[a-gA-G]#? \|/.test(l)).map((l) => l.split(" ")[0]);
    expect(names).toEqual(["e", "B", "G", "D", "A", "E"]);
  });

  test("CL-4 gt lens prints the title and a neck", () => {
    const r = run(["lens", "B minor pentatonic box 1"]);
    expect(r.code).toBe(0);
    expect(r.out.split("\n")[0]).toBe("B minor pentatonic, box 1 (E shape)");
    expect(r.out.split("\n").filter((l) => /^[a-gA-G]#? \|/.test(l))).toHaveLength(6);
  });
});

describe("CL-5 exit codes", () => {
  test("CL-5 usage and import failures exit 1 with a message on stderr", () => {
    for (const argv of [[], ["bogus"], ["inspect"], ["inspect", "/nonexistent/file.gp5"], ["lens", "gibberish"]]) {
      const r = run(argv);
      expect(r.code, argv.join(" ")).toBe(1);
      expect(r.err.length).toBeGreaterThan(0);
      expect(r.err).not.toMatch(/\n\s+at /);
    }
  });

  test("CL-5 --help exits 0 and documents the lens grammar", () => {
    const r = run(["--help"]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/gt lens/);
    expect(r.out).toMatch(/box N/);
  });
});
