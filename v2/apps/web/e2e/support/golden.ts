/**
 * Page-side support for e2e/reference.spec.ts. Loaded in the page through the
 * Vite dev server (`import("/e2e/support/golden.ts")`), so `?raw` globs and the
 * engine packages work here; the spec file itself runs in Node and cannot use
 * them. Engine packages are allowed in e2e support code (they are banned only
 * in src/reference).
 *
 * The committed golden frame JSON is what gets drawn: view-models are built
 * from it and never from a recomputed frame. A fresh `frameAt` runs next to it
 * only to prove the golden still equals engine truth.
 */

import type {
  BendDepiction,
  ChordDiagramVM,
  ChordSymbol,
  ColorBy,
  FretboardFrame,
  Key,
  LabelMode,
  MarkerVM,
  RibbonGlyph,
  StrumGridVM,
  StrumPattern,
  StringVM,
  Voicing,
} from "@gt/contracts";
import { frameAt } from "@gt/lens";
import { chordDiagramVM, markerVMs, neckVM, stringVMs, strumGridVM, tabRibbonVM } from "@gt/viewmodels";
import { createElement, type ReactElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { prepare, type Prepared } from "../../../cli/src/pipeline";
import { ChordDiagram, Neck, StrumGrid, TabRibbon } from "../../src/reference";

const goldenFiles = import.meta.glob<string>("../../../../packages/lens/test/frame/golden/*.json", {
  query: "?raw",
  import: "default",
});
const fixtureSources = import.meta.glob<string>("../../../../fixtures/*/source.atex", {
  query: "?raw",
  import: "default",
});
const fixtureMetas = import.meta.glob<string>("../../../../fixtures/*/meta.json", {
  query: "?raw",
  import: "default",
});

async function load(files: Record<string, () => Promise<string>>, suffix: string): Promise<string> {
  const path = Object.keys(files).find((p) => p.endsWith(suffix));
  const loader = path === undefined ? undefined : files[path];
  if (loader === undefined) throw new Error(`no such file: ${suffix}`);
  return loader();
}

/** Pixel size of the neck drawing; fixed so snapshots are stable. */
export const NECK_SIZE = { width: 640, height: 240 } as const;
export const RIBBON_SIZE = { width: 640, height: 200 } as const;

export interface MountOptions {
  depiction?: BendDepiction;
  acrossPerSemitone?: number;
  colorBy?: ColorBy;
  labels?: LabelMode;
  /** Wall-clock milliseconds for the link-arc window; left out, the arcs are always drawn (static rendering). */
  nowMs?: number;
}

export interface GoldenMount {
  name: string;
  tick: number;
  /** True when the committed golden deep-equals a fresh `frameAt`. */
  engineEqual: boolean;
  /** Path of the first difference when it does not. */
  engineDiff: string | null;
  suppressed: FretboardFrame["suppressed"];
  markers: MarkerVM[];
  strings: StringVM[];
}

/** First path at which two JSON values differ, or null when they are deeply equal. */
export function firstDifference(a: unknown, b: unknown, path = "$"): string | null {
  if (a === b) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== "object") return path;
  const aIsArray = Array.isArray(a);
  if (aIsArray !== Array.isArray(b)) return path;
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(ao), ...Object.keys(bo)]);
  for (const k of [...keys].sort()) {
    if (!(k in ao) || !(k in bo)) return `${path}.${k}`;
    const d = firstDifference(ao[k], bo[k], `${path}.${k}`);
    if (d !== null) return d;
  }
  return null;
}

const prepared = new Map<string, Prepared>();
async function prepareFixture(fixture: string): Promise<{ p: Prepared; key: Key }> {
  const meta = JSON.parse(await load(fixtureMetas, `/${fixture}/meta.json`)) as { track: number; key?: Key };
  let p = prepared.get(fixture);
  if (p === undefined) {
    const source = await load(fixtureSources, `/${fixture}/source.atex`);
    p = prepare(new TextEncoder().encode(source), `${fixture}.atex`, meta.track, meta.key);
    prepared.set(fixture, p);
  }
  return { p, key: meta.key ?? p.key };
}

let root: Root | null = null;
let renderError: unknown = null;
function render(element: ReactElement): void {
  let host = document.getElementById("reference-root");
  if (host === null) {
    host = document.createElement("div");
    host.id = "reference-root";
    document.body.append(host);
    document.body.style.margin = "0";
    const app = document.getElementById("root");
    if (app !== null) app.style.display = "none";
  }
  // React reports a render error to the root instead of throwing it; surface it
  // to the caller so a failing renderer fails the test with its own message.
  root ??= createRoot(host, {
    onUncaughtError: (error) => {
      renderError = error;
    },
  });
  renderError = null;
  flushSync(() => root?.render(element));
  if (renderError !== null) {
    throw renderError instanceof Error ? renderError : new Error(String(renderError));
  }
}

/**
 * Mounts the Neck for golden file `<fixture>@<tick>` with view-models built
 * from the committed JSON: viewport = the frame's camera, depiction `across`,
 * labels `degree`, colorBy `finger` unless `opts` says otherwise.
 */
export async function mountGolden(name: string, opts: MountOptions = {}): Promise<GoldenMount> {
  const at = name.lastIndexOf("@");
  const fixture = name.slice(0, at);
  const tick = Number(name.slice(at + 1));
  const golden = JSON.parse(await load(goldenFiles, `/${name}.json`)) as FretboardFrame;
  const { p, key } = await prepareFixture(fixture);

  const fresh = frameAt(p.timeline, p.track, p.resolved, tick, { lookahead: "next" });
  const engineDiff = firstDifference(golden, JSON.parse(JSON.stringify(fresh)));

  const instrument = p.timeline.instrument;
  const neck = neckVM({ instrument, viewport: golden.camera, orientation: "horizontal", handedness: "right" });
  const settings = {
    depiction: opts.depiction ?? "across",
    labels: opts.labels ?? "degree",
    colorBy: opts.colorBy ?? "finger",
    ...(opts.acrossPerSemitone === undefined ? {} : { acrossPerSemitone: opts.acrossPerSemitone }),
  } as const;
  const markers = markerVMs(golden, neck, settings, { key, instrument });
  const strings = stringVMs(golden, neck, settings);

  render(
    createElement(Neck, {
      neck,
      markers,
      strings,
      size: NECK_SIZE,
      title: golden.title,
      ...(opts.nowMs === undefined ? {} : { nowMs: opts.nowMs }),
    }),
  );
  return {
    name,
    tick,
    engineEqual: engineDiff === null,
    engineDiff,
    suppressed: golden.suppressed,
    markers: JSON.parse(JSON.stringify(markers)) as MarkerVM[],
    strings: JSON.parse(JSON.stringify(strings)) as StringVM[],
  };
}

export interface RibbonMount {
  glyphs: RibbonGlyph[];
  lines: number;
  /** Every fret number on the ribbon, as the view-model has it. */
  frets: { string: number; text: string }[];
}

/**
 * Mounts the TabRibbon over a whole fixture, playhead at `tick`. `loopBars`
 * (1-based, inclusive) sets a loop from the start of the first to the end of
 * the last of those bars.
 */
export async function mountRibbon(
  fixture: string,
  tick: number,
  loopBars?: readonly [from: number, to: number],
): Promise<RibbonMount> {
  const { p } = await prepareFixture(fixture);
  const first = loopBars === undefined ? undefined : p.timeline.bars[loopBars[0] - 1];
  const last = loopBars === undefined ? undefined : p.timeline.bars[loopBars[1] - 1];
  const loop = first === undefined || last === undefined ? null : { a: first.startTick, b: last.endTick };
  const ribbon = tabRibbonVM(p.timeline, { startTick: 0, endTick: p.timeline.endTick, tick }, loop);
  render(createElement(TabRibbon, { ribbon, size: RIBBON_SIZE, title: `Tab ribbon, ${fixture}` }));
  return {
    glyphs: JSON.parse(JSON.stringify(ribbon.glyphs)) as RibbonGlyph[],
    lines: ribbon.lines,
    frets: ribbon.bars.flatMap((b) => b.columns.flatMap((c) => c.frets.map((f) => ({ string: f.string, text: f.text })))),
  };
}

const C_MAJOR: ChordSymbol = { root: { letter: "C", accidental: 0 }, quality: "maj" };

/** x32010 as a Voicing: arrays run from string 1 (high e) to string 6 (low E). */
const X32010: Voicing = {
  frets: [0, 1, 0, 2, 3, null],
  fingers: [0, 1, 0, 2, 3, null],
  barres: [],
  baseFret: 1,
  toneRoles: ["third", "root", "fifth", "third", "root", null],
  omitted: [],
  source: "authored",
  difficulty: 1,
};

/** A barre-less shape up the neck, so the diagram has a two-digit base fret label ("12fr"). */
const HIGH_C: Voicing = {
  frets: [12, 13, 12, 14, 15, null],
  fingers: [1, 2, 1, 3, 4, null],
  barres: [],
  baseFret: 12,
  toneRoles: ["root", "third", "fifth", "third", "root", null],
  omitted: [],
  source: "authored",
  difficulty: 4,
};

/** Mounts the ChordDiagram of an open C chord (x32010), or of a shape at base fret 12 with `"12fr"`. */
export function mountChord(shape: "open" | "12fr" = "open"): ChordDiagramVM {
  const vm = chordDiagramVM(C_MAJOR, shape === "open" ? X32010 : HIGH_C, 1, 3);
  render(createElement(ChordDiagram, { vm }));
  return JSON.parse(JSON.stringify(vm)) as ChordDiagramVM;
}

const STRUM: StrumPattern = {
  meter: [4, 4],
  slotsPerBeat: 2,
  swing: 50,
  bars: ["D.DU.UDU"],
  accents: [0],
  tripletHand: "alternate",
};

/** Mounts the StrumGrid of a pattern with the slot at `tick` current, at `size` when given. */
export function mountStrum(tick: number | null, size?: { width: number; height: number }): StrumGridVM {
  const vm = strumGridVM(STRUM, tick);
  render(createElement(StrumGrid, size === undefined ? { vm } : { vm, size }));
  return JSON.parse(JSON.stringify(vm)) as StrumGridVM;
}
