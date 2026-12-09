// Markdown rendering of the corpus soak (WP-35). Aggregates only: the output is
// passed through a last filter so no path separator or Guitar Pro file name can
// reach the document, whatever the inputs carried.
import type { Aggregate, Criterion } from "./aggregate.js";

export interface ReportMeta {
  node: string;
  date: string;
  totalMs: number;
}

const ms = (x: number): string => `${x.toFixed(1)} ms`;

function table(headers: readonly string[], rows: readonly (readonly (string | number)[])[]): string[] {
  if (rows.length === 0) return ["None.", ""];
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.join(" | ")} |`),
    "",
  ];
}

const sortedEntries = (m: Record<string, number>): [string, number][] =>
  Object.entries(m).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));

function sanitise(text: string): string {
  return text.replace(/[\\/]/g, " ").replace(/\.gp/gi, " gp");
}

export function renderReport(a: Aggregate, criteria: readonly Criterion[], meta: ReportMeta): string {
  const lines: string[] = [];
  const allPass = criteria.every((c) => c.pass);
  lines.push("# Corpus soak (WP-35)", "");
  lines.push(
    "The engine's real-world acceptance test: every Guitar Pro file under the corpus folder goes through `importScore`, `compile`, hand positions, fingering, `autoLens`, `resolveLens` and `frameAt` at 20 evenly spaced ticks of the default track. The report holds aggregates only; no file name, path or title is written, and the corpus is read-only and never copied.",
    "",
  );
  lines.push(`- Result: **${allPass ? "PASS" : "FAIL"}**`);
  lines.push(`- Date: ${meta.date}`);
  lines.push(`- Node: ${meta.node}`);
  lines.push(`- Files: ${a.total}`, "");

  lines.push("## Pass criteria", "");
  lines.push(...table(["Criterion", "Result", "Detail"], criteria.map((c) => [c.title, c.pass ? "PASS" : "FAIL", c.detail])));

  lines.push("## Files by format", "");
  lines.push(
    ...table(
      ["Format", "Files", "Parsed"],
      Object.keys(a.byFormat)
        .sort()
        .map((f) => [f, a.byFormat[f] ?? 0, a.parsedByFormat[f] ?? 0]),
    ),
  );

  lines.push("## Failures by cause", "");
  lines.push(...table(["Stage and cause", "Files"], sortedEntries(a.failuresByCause)));

  lines.push("## Cap rejections", "");
  lines.push(
    ...table(
      ["Cap", "Format", "Files"],
      Object.keys(a.capRejections)
        .sort()
        .flatMap((cause) =>
          Object.entries(a.capRejections[cause] ?? {})
            .sort((x, y) => x[0].localeCompare(y[0]))
            .map(([f, n]) => [cause, f, n]),
        ),
    ),
  );

  lines.push("## Uncaught exceptions", "");
  lines.push(...table(["Stage, class and scrubbed message", "Files"], sortedEntries(a.exceptions)));

  lines.push("## Bends", "");
  lines.push(
    `- Files that needed the bend guard (\`bend-units-rescaled\`): ${a.bendGuardFiles}`,
    `- Bends in parsed scores, all tracks: ${a.bendCount}`,
    `- Bends over 12 quarter tones after the guard: ${a.bendOverLimit}`,
    `- Bends with a dip below zero: ${a.bendDips} (informational: the contract's \`Semitones\` is signed and does not forbid a dip, so a dip is not a violation)`,
    "",
    "Bend peak after the guard, in quarter tones (a quarter tone is half a semitone; a full bend is 4), rounded to the nearest whole quarter tone:",
    "",
  );
  lines.push(
    ...table(
      ["Peak", "Bends"],
      Object.entries(a.bendHistogram).map(([k, v]) => [k, v]),
    ),
  );

  lines.push("## Invariants", "");
  lines.push(
    "Overlap counts pairs of events on one string where the later event starts before the earlier one ends (`tick < previous tick + previous duration`). The timeline contract says events are never two sounding on one string at once and that a tied continuation is folded into one event's duration, so no tie or let-ring exemption is applied: let-ring does not lengthen `duration`.",
    "",
    `- Files with overlapping events: ${a.overlapFiles} (${a.overlapPairs} pairs)`,
    `- Files where \`frameAt\` threw: ${a.frameThrowFiles} (${a.frameThrows} frames of ${a.framesRun} run in ${a.framed} files)`,
    "",
  );

  lines.push("## Timings", "");
  lines.push(
    `- Total wall time: ${ms(meta.totalMs)}`,
    `- Per file p50: ${ms(a.timing.p50Ms)}`,
    `- Per file p95: ${ms(a.timing.p95Ms)}`,
    `- Per file max: ${ms(a.timing.maxMs)}`,
    "",
  );
  return sanitise(lines.join("\n"));
}

export function renderBlocked(reason: string): string {
  return sanitise(`BLOCKED: ${reason}`);
}
