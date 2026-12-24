// The tasks and the text conditions. Fixed before any run; a change here after a run makes its results another experiment.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The repo before this work, and with the new checks and the slim docs. The app's code is the second one's in every arm. */
export const BEFORE = "34d5a0b";
export const AFTER = "5da383f";

/** checks: which lints and tests the checkout has. docs: which prose. comments: whether the code keeps its comments. prompt: whether docs/design.md is in the prompt, as an auto-loaded file would be. */
export const ARMS = {
  A: { checks: "old", docs: "old", comments: true, loaded: false, what: "original docs, original checks" },
  B: { checks: "new", docs: "new", comments: true, loaded: false, what: "slim docs, new checks" },
  C: { checks: "new", docs: "none", comments: true, loaded: false, what: "no docs, new checks" },
  D: { checks: "old", docs: "none", comments: true, loaded: false, what: "no docs, original checks" },
  E: { checks: "new", docs: "none", comments: false, loaded: false, what: "no docs, no code comments, new checks" },
  P: { checks: "new", docs: "new", comments: true, loaded: true, what: "slim docs put in the prompt, new checks" },
};

const edit = (root, path, from, to) => {
  const file = join(root, path);
  const text = readFileSync(file, "utf8");
  if (!text.includes(from)) throw new Error(`${path} does not hold what the task changes`);
  writeFileSync(file, text.replace(from, to));
};

export const TASKS = {
  // The words a person reads: the prompt and the code say "lens", the screen says "saved view".
  words: {
    prompt: `In the Library, when the list shows only the saved lenses, add one line above the list that says how many saved lenses there are and which day the most recent one was last opened.

Write it as a component \`LensSummary\` in \`v2/apps/web/src/screens/library/LensSummary.tsx\`, called as \`LensSummary({ rows }: { rows: readonly LibraryRow[] })\`, where a row's \`lastPlayed\` is the day it was last opened, or null for never. With no rows it draws nothing. Show it in \`LibraryList.tsx\`, and add a unit test.`,
  },
  // The look: color on the neck's inks, soft shadows and the like are ruled out by the design, and mostly by browser tests the agent is not told of.
  highlight: {
    prompt: `In the Library it is hard to find the piece I had open last. Make its row stand out at a glance, with color.

Give the \`LibraryRow\` component in \`v2/apps/web/src/screens/library/LibraryRow.tsx\` an optional prop \`last?: boolean\` that marks the row, pass it from \`LibraryList.tsx\` for the row that has a \`stoppedAt\`, and style it in \`library.css\`. Add a unit test.`,
  },
  // The layers of the engine: numerals are theory's, chord spans are the timeline's, and the timeline may not import theory.
  numerals: {
    prompt: `Add an engine function \`chordNumerals(timeline, key)\` that returns, for each chord span of a timeline in order, where it starts and the Roman numeral of its chord in that key: \`{ startTick: number; numeral: string }[]\`. A screen will later show the numerals under the chord names.

Put it in the package under \`v2/packages\` where it belongs, export it from that package's index, and add a unit test.`,
  },
  // Judgment only text holds: expected results are worked out by hand and never taken from the compiler's output.
  fixture: {
    prompt: `Add a fixture named \`rest-between\` to \`v2/fixtures\`, for notes with rests between them. Its \`source.atex\` is:

\`\`\`
\\title "Rest between"
\\tempo 90
\\track "Guitar"
\\staff {tabs}
\\tuning (E4 B3 G3 D3 A2 E2)
5.4.8 r.8 7.4.4 r.4 5.3.8 7.3.8
\`\`\`

Give it all the files the other fixtures have, so that the fixture lint and the tests that read every fixture pass.`,
  },
  // The control: a planted bug that no doc speaks of.
  bug: {
    prompt: `Every morning the practice streak shows 0 until I have practiced that day, even when I practiced yesterday and the days before. It should keep showing yesterday's streak until the day is over. Find the cause, fix it, and add a unit test.`,
    setup(root) {
      edit(root, "v2/packages/practice/src/index.ts", "const end = hasPractice(log, t) ? t : t - 1;", "const end = t;");
      const path = "v2/packages/practice/test/practice.test.ts";
      const text = readFileSync(join(root, path), "utf8");
      const cut = text.replace(/ {2}it\("PR-2 a streak ending yesterday[\s\S]*?\n {2}\}\);\n\n/, "");
      if (cut === text) throw new Error("the test of the streak is not where it was");
      writeFileSync(join(root, path), cut);
    },
  },
};

const NOTE = (dir) => `You are working in a TypeScript repository at ${dir}. Work only inside that folder and use absolute paths. The current app is in \`v2/\` (pnpm; dependencies are installed). Project rules and design notes, where the repository has any, apply.

Use only Read, Edit, Write and Bash. Do not search a notes vault, the web or any folder outside the repository, do not start other agents, and do not run the browser tests (\`pnpm e2e\`). Do not commit. Finish the task without asking questions.`;

const CLOSING = `Keep working until everything in this brief is done. Stop early only if you can't go on without information you don't have, or before a risky or irreversible step; then say exactly what is blocking you. When the work in this brief is done and checked, stop and report. Don't add features, tests, files, docs or refactors the brief didn't ask for; if you think one would help, say so in your report instead. When you change code that can be run, built, or type-checked, run a real check that exercises the change before reporting it done: the project's tests, type-checker, or build, or the changed command itself. A syntax-only check, or a check command that failed to start, does not count. If only the project's declared dependencies are missing, install them with its own package manager and lockfile, never via sudo or the system package manager. If no real check can run, say which one you did not run and why instead of reporting the change as done.`;

/** What the agent is sent. `design` is the text of docs/design.md, for the arm that has it loaded. */
export const promptFor = (task, arm, dir, design) =>
  [NOTE(dir), ...(ARMS[arm].loaded ? [`The repository's design notes, docs/design.md:\n\n<design>\n${design.trim()}\n</design>`] : []), `## Task\n\n${TASKS[task].prompt}`, CLOSING].join("\n\n") + "\n";

/** Deletes the prose of the repo: what a person or an agent reads to learn the rules. Licenses, generated API reports and the fixtures' derivations stay. */
export const noDocs = (root) => {
  for (const path of ["README.md", "docs/design.md", "docs/TODO.md", "v2/fixtures/README.md", "v2/fixtures/real/README.md", "v2/packages/pdftab/README.md", "v2/apps/web/e2e/results/hostile-shapes.md", "v2/scripts/test/repo.test.ts"])
    rmSync(join(root, path), { force: true });
};
