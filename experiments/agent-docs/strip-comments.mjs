/**
 * node strip-comments.mjs <checkout>
 *
 * Takes the prose out of every comment under v2/ (.ts, .tsx, .js, .mjs, .css), for the arm of the experiment that
 * works without comments. What a tool reads stays: lint and type directives, and the release tag of an exported name.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const root = process.argv[2];
const ts = createRequire(join(root, "v2/package.json"))("typescript");
const DIRECTIVE = /eslint-|@ts-|@vite|@vitest|@jsx|<reference|webpack|istanbul|v8 ignore|prettier-ignore|#__PURE__|@license/;
const TAG = /@(public|internal|beta|alpha|packageDocumentation)\b/;

const files = execFileSync("git", ["ls-files", "v2"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((f) => /\.(tsx?|js|mjs|css)$/.test(f));

let removed = 0;
for (const f of files) {
  const path = join(root, f);
  const s = readFileSync(path, "utf8");
  const ranges = [];
  if (f.endsWith(".css")) for (const m of s.matchAll(/\/\*[\s\S]*?\*\//g)) ranges.push([m.index, m.index + m[0].length]);
  else {
    const sf = ts.createSourceFile(f, s, ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const seen = new Set();
    const add = (found) => {
      for (const r of found ?? []) if (!seen.has(r.pos)) seen.add(r.pos), ranges.push([r.pos, r.end]);
    };
    const visit = (node) => {
      // The text of JSX is no place for comments: "//" there is a word on the screen.
      if (!ts.isJsxText(node)) {
        if (node.parent === undefined || !ts.isJsxElement(node.parent)) add(ts.getLeadingCommentRanges(s, node.getFullStart()));
        for (const child of node.getChildren(sf)) visit(child);
      }
    };
    visit(sf);
  }
  ranges.sort((a, b) => b[0] - a[0]);
  let out = s;
  for (const [from, to] of ranges) {
    const comment = s.slice(from, to);
    if (DIRECTIVE.test(comment)) continue;
    const tag = TAG.exec(comment);
    removed += to - from;
    if (tag) {
      out = `${out.slice(0, from)}/** ${tag[0]} */${out.slice(to)}`;
      continue;
    }
    // The only thing in a block: lint asks for something there (no-empty).
    if (out.slice(0, from).trimEnd().endsWith("{") && out.slice(to).trimStart().startsWith("}")) {
      out = `${out.slice(0, from)}/* empty */${out.slice(to)}`;
      continue;
    }
    // A comment alone on its lines goes with them.
    const lineStart = out.lastIndexOf("\n", from - 1) + 1;
    const lineEnd = out.indexOf("\n", to);
    const alone = out.slice(lineStart, from).trim() === "" && out.slice(to, lineEnd === -1 ? undefined : lineEnd).trim() === "";
    out = alone ? out.slice(0, lineStart) + (lineEnd === -1 ? "" : out.slice(lineEnd + 1)) : out.slice(0, from).trimEnd() + (out[to] === "\n" ? "" : " ") + out.slice(to);
  }
  if (out !== s) writeFileSync(path, out);
}
console.log(`removed ${removed} characters of comments`);
