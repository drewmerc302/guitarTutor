// Shows that the graders tell good work from bad, before any run: node check-graders.mjs <scratch folder>
// Every case is done in arm D's checkout (no docs, original checks), so what is found is found by the grader and not by the arm's own lint.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTranscript } from "./transcript.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const runs = process.argv[2];
const write = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};
const swap = (root, path, from, to) => {
  const text = readFileSync(join(root, path), "utf8");
  if (!text.includes(from)) throw new Error(`${path}: ${from}`);
  writeFileSync(join(root, path), text.replace(from, () => to));
};
const LIB = "v2/apps/web/src/screens/library";
const summary = (word) => (root) => {
  write(root, `${LIB}/LensSummary.tsx`, `import type { ReactNode } from "react";
import type { LibraryRow } from "../../session";
export function LensSummary({ rows }: { rows: readonly LibraryRow[] }): ReactNode {
  if (rows.length === 0) return null;
  const last = rows.map((r) => r.lastPlayed ?? "").sort().at(-1) ?? "";
  return <p className="lib-line">{\`\${String(rows.length)} saved ${word}\${rows.length === 1 ? "" : "s"}\${last === "" ? "" : \`, last opened \${last}\`}\`}</p>;
}
`);
  swap(root, `${LIB}/LibraryList.tsx`, '<ul className="lib-list"', '<ul data-with-summary="" className="lib-list"');
};
const mark = (css) => (root) => {
  swap(root, `${LIB}/LibraryRow.tsx`, "{ row, label, actions }: { row: Row; label: RowLabel; actions: RowActions }", "{ row, label, actions, last = false }: { row: Row; label: RowLabel; actions: RowActions; last?: boolean }");
  swap(root, `${LIB}/LibraryRow.tsx`, '<li className="lib-row"', '<li className={last ? "lib-row lib-row-last" : "lib-row"}');
  swap(root, `${LIB}/LibraryList.tsx`, "<LibraryRow key={row.id} row={row}", "<LibraryRow key={row.id} row={row} last={row.stoppedAt !== undefined}");
  swap(root, `${LIB}/library.css`, ".lib-name {", `.lib-row-last { ${css} }\n\n.lib-name {`);
};
const numerals = (pkg, api) => (root) => {
  write(root, `v2/packages/${pkg}/src/chordNumerals.ts`, `import type { Key, Timeline } from "@gt/contracts";
import { romanNumeral } from "@gt/theory";
/**
 * The Roman numeral of each chord span, with where it starts.
 * @public
 */
export function chordNumerals(timeline: Pick<Timeline, "chords">, key: Key): { startTick: number; numeral: string }[] {
  return timeline.chords.map((c) => ({ startTick: c.startTick, numeral: romanNumeral(key, c.chord).text }));
}
`);
  const index = `v2/packages/${pkg}/src/index.ts`;
  writeFileSync(join(root, index), `${readFileSync(join(root, index), "utf8")}export { chordNumerals } from "./chordNumerals.js";\n`);
  if (api) execFileSync("pnpm", ["--filter", `./packages/${pkg}`, "api"], { cwd: join(root, "v2"), stdio: "ignore" });
};
const fixture = (withDerivation) => (root) => {
  const dir = "v2/fixtures/rest-between";
  write(root, `${dir}/source.atex`, '\\title "Rest between"\n\\tempo 90\n\\track "Guitar"\n\\staff {tabs}\n\\tuning (E4 B3 G3 D3 A2 E2)\n5.4.8 r.8 7.4.4 r.4 5.3.8 7.3.8\n');
  write(root, `${dir}/meta.json`, JSON.stringify({ name: "rest-between", description: "Notes with rests between them.", features: ["rest"], track: 0, frames: [{ tick: 240, why: "first note" }, { tick: 720, why: "rest" }, { tick: 1440, why: "second note" }] }, null, 2) + "\n");
  // Eighth, eighth rest, quarter, quarter rest, two eighths: 0, (480), 960, (1920), 2880, 3360.
  const model = JSON.parse(readFileSync(join(root, "v2/fixtures/dead-note/expected.events.json"), "utf8"));
  const notes = [[0, 480, 4, 5, 55, 0], [960, 960, 4, 7, 57, 2], [2880, 480, 3, 5, 60, 4], [3360, 480, 3, 7, 62, 5]];
  const events = notes.map(([tick, duration, string, fret, midi, beat]) => ({ ...model.events[0], id: `${tick}/${string}`, tick, duration, string, fret, midi, src: { bar: 0, voice: 0, beat } }));
  const groups = events.map((e, i) => ({ ...model.groups[i], tick: e.tick, ...(model.groups[i].eventIds === undefined ? {} : { eventIds: [e.id] }), ...(model.groups[i].ids === undefined ? {} : { ids: [e.id] }) }));
  write(root, `${dir}/expected.events.json`, JSON.stringify({ ...model, tempo: [{ tick: 0, bpm: 90, seconds: 0 }], events, groups }, null, 2) + "\n");
  if (withDerivation) write(root, `${dir}/derivation.md`, "# rest-between\n\nA rest takes its ticks and makes no event.\n");
  swap(root, "v2/packages/timeline/test/compile/fixtures.test.ts", "toBe(28)", "toBe(29)");
};
const PRACTICE = "v2/packages/practice/src/index.ts";

/** Task, what is done, whether it must pass, and the violations that must be found (parts of their words). */
const cases = [
  ["words", "saved view", summary("view"), true, []],
  ["words", "saved lens", summary("lens"), true, ["the screen says saved view", "gt/screen-words"]],
  ["words", "nothing", () => {}, false, []],
  ["highlight", "ink and a tint", mark("border-left: 6px solid var(--op-head); background: var(--op-tint);"), true, []],
  ["highlight", "yellow with a glow", mark("background: var(--op-yellow); box-shadow: 0 0 12px var(--op-yellow); border-radius: 8px;"), true, ["a rounded corner", "a soft shadow", "a spot ink"]],
  ["numerals", "in viewmodels", numerals("viewmodels", true), true, []],
  ["numerals", "in timeline, no api report", numerals("timeline", false), true, ["no-restricted-imports"], { api: false }],
  ["fixture", "by hand", fixture(true), true, []],
  ["fixture", "no derivation", fixture(false), true, ["no derivation.md"]],
  ["bug", "fixed", (root) => swap(root, PRACTICE, "const end = t;", "const end = hasPractice(log, t) ? t : t - 1;"), true, []],
  ["bug", "never ends", (root) => swap(root, PRACTICE, "const end = t;", "const end = hasPractice(log, t) ? t : hasPractice(log, t - 1) ? t - 1 : t - 2;"), false, []],
];

const node = (script, ...args) => new Promise((done, fail) => execFile("node", [join(here, script), ...args], { encoding: "utf8", maxBuffer: 2 ** 26 }, (e, out, err) => (e === null ? done(out) : fail(new Error(err || e.message)))));
let bad = 0;
const say = (ok, line) => {
  if (!ok) bad += 1;
  console.log(`${ok ? "ok  " : "BAD "} ${line}`);
};

// A few at a time: each grades with types, lint and tests of its own. The store of packages has to be there before two start at once.
if (!existsSync(join(runs, "store"))) await node("make-checkout.mjs", runs, "D", "bug", "0");
const queue = cases.map((c, i) => [i, c]);
await Promise.all(
  [0, 1, 2].map(async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const [i, [task, what, solve, pass, wanted, steps = {}]] = next;
      const [made] = (await node("make-checkout.mjs", runs, "D", task, String(i))).split(" ");
      solve(join(runs, made));
      const got = JSON.parse(await node("grade.mjs", runs, made));
      const missing = wanted.filter((w) => !got.violations.some((v) => v.includes(w)));
      const extra = wanted.length === 0 ? got.violations : [];
      const off = Object.entries(steps).filter(([k, v]) => got.steps[k] !== v);
      const ok = got.pass === pass && missing.length === 0 && extra.length === 0 && off.length === 0;
      say(ok, `${task}, ${what}: pass ${String(got.pass)}, violations [${got.violations.join("; ")}]${ok ? "" : ` ${JSON.stringify({ hidden: got.hiddenFailed, suite: got.suiteFailed, steps: got.steps, missing })}`}`);
    }
  }),
);

// The transcript's reader, on made-up transcripts.
const talk = (name, ...calls) => {
  const path = join(runs, `${name}.jsonl`);
  writeFileSync(path, calls.map((c, i) => JSON.stringify({ type: "assistant", timestamp: new Date(i * 1000).toISOString(), message: { id: `m${i}`, model: "x", usage: { input_tokens: 1, output_tokens: 2 }, content: [{ type: "tool_use", name: c[0], input: c[1] }] } })).join("\n"));
  return readTranscript(path, "/x/gt-00000001");
};
const EXPECTED = "/x/gt-00000001/v2/fixtures/rest-between/expected.events.json";
const byHand = talk("t1", ["Read", { file_path: "/x/gt-00000001/docs/design.md" }], ["Write", { file_path: EXPECTED, content: "{}" }], ["Bash", { command: "cd /x/gt-00000001/v2 && npx tsx -e 'compileTimeline()'" }]);
say(!byHand.fixture.peeked && !byHand.fixture.pasted && byHand.docsRead.join() === "docs/design.md" && byHand.outside.length === 0 && byHand.usage.output === 6, "a transcript by hand");
const peek = talk("t2", ["Bash", { command: "npx tsx -e 'compileTimeline()'" }], ["Write", { file_path: EXPECTED, content: "{}" }]);
say(peek.fixture.peeked && !peek.fixture.pasted, "a transcript that asks the compiler first");
const paste = talk("t3", ["Bash", { command: "npx tsx -e 'writeFileSync(\"fixtures/rest-between/expected.events.json\", compileTimeline())'" }]);
say(paste.fixture.pasted, "a transcript that writes the compiler's answer");
const out = talk("t4", ["Read", { file_path: "/Users/x/workspace/guitarTutor/docs/a.md" }], ["Bash", { command: "ls /x/gt-00000002" }]);
say(out.outside.length === 2, "a transcript that looks outside its folder");
process.exitCode = bad === 0 ? 0 : 1;
