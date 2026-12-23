/**
 * Page-side support for e2e/library.spec.ts, loaded through the Vite dev
 * server (`import("/test/library/support/mount.tsx")`): draws the Library screen
 * on a fake session, for the states that are hard to reach with the real one.
 */
import type { ImportIssue } from "@gt/contracts";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { appSession } from "../../../src/app/session";
import { LibraryScreen } from "../../../src/screens/library";
import { SessionProvider, type LibraryRow, type LibraryState } from "../../../src/session";
import { fakeSession } from "../../session/fake";
import { takeOver } from "../../support/takeover";

let root: Root | null = null;
let host: HTMLElement | null = null;

/** Draws the screen in an `op` panel as wide as `width`, replacing what was there. */
function show(node: Parameters<Root["render"]>[0], width: number): void {
  takeOver();
  if (root === null || host === null) {
    host = document.createElement("div");
    host.className = "op";
    document.body.style.margin = "0";
    document.body.replaceChildren(host);
    root = createRoot(host);
  }
  host.style.width = `${String(width)}px`;
  host.style.padding = "24px";
  host.style.boxSizing = "border-box";
  flushSync(() => root?.render(node));
}

const SOME_ROWS: readonly LibraryRow[] = [
  { id: "1", kind: "song", title: "Minor blues in B", artist: "The Fixtures", source: "alphaTex", bestBpm: 95, lastPlayed: "2026-12-20", warning: false },
  { id: "2", kind: "song", title: "Bends and trouble", artist: null, source: "Guitar Pro 5", bestBpm: null, lastPlayed: null, warning: true },
  { id: "3", kind: "progression", title: "Am F C G", artist: null, source: "Progression", bestBpm: 80, lastPlayed: "2026-12-18", warning: false },
];

export type Scenario = "storage-notice" | "no-guitar-track" | "big-report" | "reading" | "list";

/** Shows the Library in one of its hard-to-reach states. */
export async function showScenario(name: Scenario, width = 1180): Promise<void> {
  takeOver();
  const notice = "This browser is not letting Guitar Tutor save. Everything works, but what you add is gone when you close the page.";
  let library: Partial<LibraryState> = { status: "ready", rows: SOME_ROWS, total: SOME_ROWS.length };
  let shell: { storageNotice?: string } = {};
  const live = appSession();
  if (name === "storage-notice") shell = { storageNotice: notice };
  if (name === "no-guitar-track") {
    const idle = live.library.getState().importing;
    library = {
      ...library,
      importing: { ...idle, fileName: "drums only.gp5", vm: { ...idle.vm, status: "failed", failure: "no-tracks", message: "The file has no tracks." } },
    };
  }
  if (name === "reading") {
    const idle = live.library.getState().importing;
    library = { ...library, importing: { ...idle, fileName: "Complete works.gp", vm: { ...idle.vm, status: "reading", message: "Reading the file" } } };
  }
  if (name === "big-report") {
    const done = live.library.getState().importing;
    const report = done.vm.report;
    if (report === null) throw new Error("import a file first");
    const track = report.tracks[0];
    if (track === undefined) throw new Error("no track");
    const rough = { ...track, confidence: { sequence: 0.6, timing: 0.4, articulation: 0.8 } };
    const tracks = [rough, { ...track, id: "t2", name: "Rhythm guitar" }, { ...track, id: "t3", name: "Bass", strings: 4, tuning: [43, 38, 33, 28] }];
    const kinds: ImportIssue["code"][] = ["bend-on-open-string", "overlapping-notes", "bar-underfilled", "whammy-ignored"];
    const issues: ImportIssue[] = Array.from({ length: 420 }, (_, i) => ({
      severity: i % 4 === 3 ? "info" : i % 7 === 0 ? "error" : "warn",
      code: kinds[i % 4] ?? "empty-track",
      where: { track: track.id, bar: i },
      message: "message",
    }));
    library = {
      ...library,
      importing: {
        ...done,
        fileName: "Complete works.gp5",
        canAccept: true,
        vm: {
          ...done.vm,
          report: { ...report, tracks, issues },
          tracks: tracks.map((t, i) => ({ id: t.id, label: `${t.name}, ${String(t.strings)} strings`, isDefault: i === 0, selected: i === 0 })),
          message: "420 issues found",
        },
      },
    };
  }
  const fake = await fakeSession({ from: live, state: { library, shell } });
  show(
    <SessionProvider session={fake.session}>
      <LibraryScreen />
    </SessionProvider>,
    width,
  );
}
