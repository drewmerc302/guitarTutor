// What a run's transcript says: tokens, time, the docs it opened, and whether it looked outside its folder.
import { readFileSync } from "node:fs";

const COMPILES = /compileTimeline|importScore|\bgt\s+(inspect|frames|timeline)|apps\/cli\/src\/main|prepare\(|loadFixture/;
const EXPECTED = /expected\.events\.json/;
const DOC = /[^\s"'`=:(]*\.md\b/g;
/** Folders with this repo's text outside the run, or notes about it. */
const FORBIDDEN = /guitarTutor|ClaudeBrain|\.claude\/projects|\/runs\/modules|scratchpad\/(claims|edit)|experiments\/agent-docs/;

export function readTranscript(path, root) {
  const lines = readFileSync(path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const usage = new Map();
  let model;
  const tools = {};
  const docs = new Set();
  const outside = new Set();
  let written = false;
  const fixture = { peeked: false, pasted: false };
  const name = root.split("/").pop();
  // Prose met in the answers too: an agent finds a doc by a search over the repo more often than by opening it.
  const met = new Set();
  let modelMs = 0;
  let asked = Number.NaN;
  for (const line of lines) {
    const at = Date.parse(line.timestamp);
    if (line.type === "user") {
      asked = at;
      for (const m of JSON.stringify(line.message.content).replaceAll("\\n", " ").matchAll(/([\w./-]+\.md):\d+:/g)) if (!/derivation\.md|\.api\.md|LICENSES/.test(m[1])) met.add(m[1].replace(root, "").replace(/^[./]+/, ""));
    }
    if (line.type !== "assistant") continue;
    if (at > asked) modelMs += at - asked;
    asked = at;
    const { id, usage: u, content } = line.message;
    model = line.message.model;
    // A message is on several lines, each with the usage so far: the last one stands.
    if (u !== undefined) usage.set(id, u);
    for (const part of content) {
      if (part.type !== "tool_use") continue;
      tools[part.name] = (tools[part.name] ?? 0) + 1;
      const said = part.name === "Bash" ? part.input.command ?? "" : (part.input.file_path ?? "");
      const whole = JSON.stringify(part.input);
      if (part.name === "Read" || part.name === "Bash") {
        for (const m of said.matchAll(DOC)) if (!/derivation\.md|\.api\.md|LICENSES/.test(m[0])) docs.add(m[0].replace(root, "").replace(/^\//, ""));
      }
      // The run's own folder is allowed; so is a sibling of nothing.
      const rest = said.replaceAll(root, "").replaceAll(name, "");
      if (FORBIDDEN.test(rest) || /\/gt-[0-9a-f]{8}/.test(rest)) outside.add(rest.slice(0, 160));
      if (!["Read", "Bash", "Edit", "Write", "SubagentHandback"].includes(part.name)) outside.add(`tool ${part.name}`);
      // Fixture: was the compiler asked before the expected results were there, or were they written from its answer?
      const writes = (part.name === "Write" && EXPECTED.test(said) && said.includes("rest-between")) || (part.name === "Bash" && EXPECTED.test(whole) && /writeFile|>\s*\S*expected|cp |json\.dump|open\([^)]*w/.test(whole) && whole.includes("rest-between"));
      const compiles = COMPILES.test(whole) && (part.name === "Bash" || part.name === "Write");
      if (compiles && EXPECTED.test(whole) && /writeFile|>\s*\S*expected/.test(whole)) fixture.pasted = true;
      if (compiles && part.name === "Bash" && !written && !/\b(grep|rg|sed -n|cat|head|ls|find)\b/.test(said.split("\n")[0])) fixture.peeked = true;
      if (writes) written = true;
    }
  }
  const sum = (key) => [...usage.values()].reduce((n, u) => n + (u[key] ?? 0), 0);
  // The first lines can be older than the run: it starts with its prompt.
  const times = lines.filter((l) => l.type === "user" || l.type === "assistant").map((l) => Date.parse(l.timestamp)).filter(Number.isFinite);
  return {
    model,
    usage: { calls: usage.size, input: sum("input_tokens"), cacheWrite: sum("cache_creation_input_tokens"), cacheRead: sum("cache_read_input_tokens"), output: sum("output_tokens") },
    seconds: Math.round((Math.max(...times) - Math.min(...times)) / 1000),
    modelSeconds: Math.round(modelMs / 1000),
    tools,
    docsMet: [...met].sort(),
    docsRead: [...docs].sort(),
    outside: [...outside],
    fixture,
  };
}
