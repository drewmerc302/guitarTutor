/**
 * Page-side support for e2e/parts.spec.ts, loaded through the Vite dev server
 * (`import("/test/parts/support/mount.tsx")`): mounts the shared parts with
 * view-models from the real builders, and plays a neck and a ribbon together to
 * measure them.
 */
import type { ChordDiagramVM, FretWindow, StrumPattern, Voicing } from "@gt/contracts";
import { frameAt } from "@gt/lens";
import { bendGaugeVM, chordDiagramVM, markerVMs, neckVM, strumGridVM, stringVMs } from "@gt/viewmodels";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Button, Choice, Disclosure, FilePicker, Range, SearchField, Select, Tabs, TextField, Toggle } from "../../../src/design";
import { NeckView, neckSize } from "../../../src/neck";
import { takeOver } from "../../support/takeover";
import { ChordDiagram, FingerLegend, NowNext, Sheet, StrumGrid, TabRibbon, Toast, type LoopBars, type RibbonForm, type ToastMessage } from "../../../src/parts";
import { piece, ribbonOf, spanOf } from "./piece";

let root: Root | null = null;
let host: HTMLElement | null = null;

/** Draws `node` in an `op` panel, `width` pixels wide or as wide as it comes; a second call updates the first drawing. */
function show(node: ReactNode, width?: number, pad = 0): void {
  takeOver();
  if (root === null || host === null) {
    host = document.createElement("div");
    host.className = "op";
    document.body.style.margin = "0";
    document.body.replaceChildren(host);
    root = createRoot(host);
  }
  host.style.width = width === undefined ? "max-content" : `${width}px`;
  host.style.padding = `${pad}px`;
  flushSync(() => root?.render(node));
}

/** What the parts reported, in order; read by the spec. */
interface Told {
  seeks: number[];
  seekBars: number[];
  loops: [number, number][];
  files: string[];
  numbers: number[];
}
const told: Told = { seeks: [], seekBars: [], loops: [], files: [], numbers: [] };
export const reports = (): Told => told;

// ---------------------------------------------------------------------------
// Ribbon
// ---------------------------------------------------------------------------

export interface RibbonOptions {
  /** First bar (0-based) and number of bars of the window. */
  from?: number;
  bars?: number;
  tick?: number;
  loop?: LoopBars | null;
  form?: RibbonForm;
  width?: number;
  reducedMotion?: boolean;
  /** Bars in the piece; with it the ribbon can also ask for bars off the page. */
  barCount?: number;
  /** Ticks across the width: more of them make every bar narrower. */
  ticksInView?: number;
}

function Ribbon({ from = 0, bars = 4, tick = 0, loop: first = null, form, width = 1180, reducedMotion, barCount, ticksInView }: RibbonOptions): ReactNode {
  const [loop, setLoop] = useState(first);
  const span = spanOf(from, bars);
  return (
    <TabRibbon
      ribbon={ribbonOf(span, tick, loop)}
      span={span}
      width={width}
      loop={loop}
      reducedMotion={reducedMotion}
      {...(form === undefined ? {} : { form })}
      barCount={barCount}
      {...(ticksInView === undefined ? {} : { ticksInView })}
      onSeekBar={barCount === undefined ? undefined : (index) => told.seekBars.push(index)}
      onSeek={(t) => told.seeks.push(t)}
      onLoop={(fromBar, toBar) => {
        told.loops.push([fromBar, toBar]);
        setLoop({ fromBar, toBar });
      }}
    />
  );
}

export function mountRibbon(options: RibbonOptions = {}): void {
  show(<Ribbon {...options} />);
}

// ---------------------------------------------------------------------------
// Chords, strumming
// ---------------------------------------------------------------------------

const C = { root: { letter: "C", accidental: 0 }, quality: "maj" } as const;
const G = { root: { letter: "G", accidental: 0 }, quality: "maj" } as const;

const OPEN_C: Voicing = {
  frets: [0, 1, 0, 2, 3, null],
  fingers: [0, 1, 0, 2, 3, null],
  barres: [],
  baseFret: 1,
  toneRoles: ["third", "root", "fifth", "third", "root", null],
  omitted: [],
  source: "authored",
  difficulty: 1,
};
const BARRE_G: Voicing = {
  frets: [3, 3, 4, 5, 5, 3],
  fingers: [1, 1, 2, 4, 3, 1],
  barres: [{ fret: 3, fromString: 1, toString: 6, finger: 1 }],
  baseFret: 3,
  toneRoles: ["root", "fifth", "third", "root", "fifth", "root"],
  omitted: [],
  source: "caged",
  difficulty: 3,
};
const chords = (): [ChordDiagramVM, ChordDiagramVM] => [chordDiagramVM(C, OPEN_C, 1, 4), chordDiagramVM(G, BARRE_G, 2, 4)];

export function mountChords(): void {
  const [c, g] = chords();
  show(
    <div style={{ display: "flex", gap: 32, alignItems: "end" }}>
      <ChordDiagram vm={c} />
      <ChordDiagram vm={g} />
      <ChordDiagram vm={g} size="large" />
      <ChordDiagram vm={c} size="large" mode="play" />
    </div>,
    undefined,
    16,
  );
}

/** Every kind of slot: down and up, air swings, accents, a chuck, palm, bass, light and short strums. */
const PATTERN: StrumPattern = { meter: [4, 4], slotsPerBeat: 2, swing: 50, bars: ["D.DU.UDU", "bUxupUsU"], accents: [0, 6], tripletHand: "alternate" };

export function mountStrum(tick: number | null): void {
  show(<StrumGrid vm={strumGridVM(PATTERN, tick)} />, undefined, 16);
}

export function mountNowNext(barsRemaining: number): void {
  const [c, g] = chords();
  show(<NowNext vm={{ now: { name: "G", diagram: g }, next: { name: "C", diagram: c }, barsRemaining }} />, 1180, 16);
}

export function mountLegend(): void {
  show(<FingerLegend suggested />, undefined, 16);
}

// ---------------------------------------------------------------------------
// Sheet, toast, form pieces
// ---------------------------------------------------------------------------

/** A sheet, with the toast where an app has it: beside the page, outside the sheet. */
function SheetPage({ from, toast = null }: { from: "side" | "bottom"; toast?: ToastMessage | null }): ReactNode {
  const [open, setOpen] = useState(false);
  const [capo, setCapo] = useState(2);
  return (
    <div style={{ height: 780, padding: 20 }}>
      <Button onClick={() => setOpen(true)}>Tuning and capo</Button> <Button>Behind the sheet</Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Tuning and capo" from={from}>
        <Range label="Capo" value={capo} min={0} max={12} onChange={setCapo} />
      </Sheet>
      <Toast message={toast} ms={700} />
    </div>
  );
}

export function mountSheet(from: "side" | "bottom", toast: ToastMessage | null = null): void {
  show(<SheetPage from={from} toast={toast} />, 1180);
}

export function mountToast(message: ToastMessage | null, ms?: number): void {
  show(<Toast message={message} {...(ms === undefined ? {} : { ms })} />, 1180);
}

const TUNINGS = ["Standard", "Drop D", "Half a step down", "Open G", "Open D", "DADGAD"].map((label) => ({ value: label, label }));

function Forms(): ReactNode {
  const [name, setName] = useState("Slow blues");
  const [filter, setFilter] = useState("b3, 5, rot");
  const [query, setQuery] = useState("blues");
  const [tuning, setTuning] = useState("Standard");
  const [labels, setLabels] = useState("Degree");
  const [ring, setRing] = useState(true);
  const [count, setCount] = useState(false);
  const [offset, setOffset] = useState(-40);
  const [tab, setTab] = useState<"scale" | "chord" | "triads">("scale");
  return (
    <div style={{ display: "grid", gap: 20 }}>
      <TextField label="Name" value={name} onChange={setName} hint="Shown in your library" />
      <TextField label="Notes to show" value={filter} onChange={setFilter} error="There is no note called rot" />
      <SearchField label="Search your library" value={query} onChange={setQuery} />
      <Select<string> label="Tuning" options={TUNINGS} value={tuning} onChange={setTuning} />
      <Choice<string> legend="Labels" options={["Degree", "Note", "Finger"].map((l) => ({ value: l, label: l }))} value={labels} onChange={setLabels} />
      <div>
        <Toggle label="Show the next notes" checked={ring} onChange={setRing} /> <Toggle label="Count in" checked={count} onChange={setCount} />
      </div>
      <Range
        label="Sound delay"
        unit="ms"
        min={-300}
        max={300}
        step={10}
        value={offset}
        onChange={(v) => {
          told.numbers.push(v);
          setOffset(v);
        }}
      />
      <FilePicker label="Choose a song file, or drop it here" hint="Guitar Pro or MusicXML" accept=".atex,.gp5" onFile={(f) => told.files.push(f.name)} />
      <Disclosure summary="What was found in the file">
        <p>Two guitar tracks, 12 bars.</p>
      </Disclosure>
      <Tabs<"scale" | "chord" | "triads">
        label="Kind"
        tabs={[
          { id: "scale", label: "Scale" },
          { id: "chord", label: "Chord" },
          { id: "triads", label: "Triads" },
        ]}
        value={tab}
        onChange={setTab}
      >
        <p style={{ margin: 0 }}>{`Pick a ${tab}.`}</p>
      </Tabs>
    </div>
  );
}

function Panels(): ReactNode {
  const [tab, setTab] = useState<"words" | "button">("words");
  return (
    <Tabs<"words" | "button">
      label="Panels"
      tabs={[
        { id: "words", label: "Words" },
        { id: "button", label: "With a button" },
      ]}
      value={tab}
      onChange={setTab}
    >
      {tab === "words" ? <p>Only words.</p> : <Button>Inside</Button>}
    </Tabs>
  );
}

export function mountPanels(): void {
  show(<Panels />, 560, 20);
}

export function mountForms(width: number): void {
  show(<Forms />, width, 20);
}

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

interface Moment {
  tick: number;
  nowMs: number;
  camera: FretWindow;
}

const WIDTH = 1180;
const TICKS_PER_MS = 1920 / 1000;
const LOW: FretWindow = { loFret: 4, hiFret: 13 };
const HIGH: FretWindow = { loFret: 9, hiFret: 18 };
/** The pass moves the camera this often when it is asked to: a move is under way 40% of the time. */
const MOVE_EVERY_MS = 1000;

export interface Pass {
  frames: number;
  /** Frames a second over the pass, and over the frames in which the camera moved. */
  fps: number;
  movingFps: number;
  movingFrames: number;
  /** Longest time between two frames, and the 95th percentile of the time spent drawing one, in milliseconds. */
  longestGap: number;
  draw95: number;
  /** Changes to the printed page other than a new window; `aria-hidden`, which follows the bars in sight, paints nothing. */
  repaints: number;
}

/** Plays the piece for `ms` milliseconds with neck and ribbon in view. */
export async function play(ms: number, moveCamera: boolean): Promise<Pass> {
  const p = piece();
  const { instrument, bars } = p.timeline;
  const settings = { depiction: "across", labels: "degree", colorBy: "finger" } as const;
  const necks = new Map([LOW, HIGH].map((w) => [w, neckVM({ instrument, viewport: w, orientation: "horizontal", handedness: "right" })]));

  let moment: Moment = { tick: 0, nowMs: performance.now(), camera: LOW };
  let changed = (): void => undefined;
  const listeners = new Set<() => void>();
  const subscribe = (l: () => void): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  changed = () => listeners.forEach((l) => l());
  const useMoment = (): Moment => useSyncExternalStore(subscribe, () => moment);

  function Neck(): ReactNode {
    const { tick, nowMs, camera } = useMoment();
    const neck = necks.get(camera);
    if (neck === undefined) return null;
    const frame = frameAt(p.timeline, p.track, p.resolved, tick, { lookahead: "next" });
    return (
      <NeckView
        neck={neck}
        markers={markerVMs(frame, neck, settings, { key: p.key, instrument })}
        strings={stringVMs(frame, neck, settings)}
        size={neckSize(neck, WIDTH)}
        title={frame.title}
        mode="play"
        nowMs={nowMs}
        bends={frame.active.map(bendGaugeVM).filter((b) => b !== null)}
        reducedMotion={false}
      />
    );
  }

  const windows = new Map<number, ReturnType<typeof ribbonOf>>();
  function Tab(): ReactNode {
    const { tick } = useMoment();
    const bar = bars.findIndex((b) => tick < b.endTick);
    const from = Math.max(0, bar - 1);
    const span = spanOf(from, 4);
    // Built once per window, as the ribbon asks for.
    const built = windows.get(from) ?? ribbonOf(span, span.startTick);
    windows.set(from, built);
    return <TabRibbon ribbon={{ ...built, playheadX: (tick - span.startTick) / (span.endTick - span.startTick) }} span={span} width={WIDTH} reducedMotion={false} />;
  }

  show(
    <>
      <Tab />
      <Neck />
    </>,
  );
  await document.fonts.ready;

  let repaints = 0;
  const observer = new MutationObserver((list) => {
    for (const m of list) if ((m.type === "attributes" && m.attributeName !== "aria-hidden") || m.type === "characterData") repaints++;
  });
  const print = document.querySelector(".op-ribbon-print");
  if (print !== null) observer.observe(print, { subtree: true, attributes: true, characterData: true });

  const times: number[] = [];
  const moving: number[] = [];
  const draws: number[] = [];
  const started = await new Promise<number>((resolve) => requestAnimationFrame(resolve));
  await new Promise<void>((resolve) => {
    const step = (at: number): void => {
      const since = at - started;
      if (since >= ms) return resolve();
      const before = performance.now();
      moment = { tick: (since * TICKS_PER_MS) % p.timeline.endTick, nowMs: at, camera: moveCamera && Math.floor(since / MOVE_EVERY_MS) % 2 === 1 ? HIGH : LOW };
      flushSync(changed);
      draws.push(performance.now() - before);
      if (times.length > 0 && document.querySelector('[data-part="leaving"]') !== null) moving.push(at - (times[times.length - 1] as number));
      times.push(at);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  observer.disconnect();
  const gaps = times.slice(1).map((t, i) => t - (times[i] as number));
  const rate = (list: number[]): number => (list.length === 0 ? 0 : (1000 * list.length) / list.reduce((a, b) => a + b, 0));
  draws.sort((a, b) => a - b);
  return {
    frames: times.length,
    fps: rate(gaps),
    movingFps: rate(moving),
    movingFrames: moving.length,
    longestGap: Math.max(...gaps),
    draw95: draws[Math.floor(draws.length * 0.95)] ?? 0,
    repaints,
  };
}
