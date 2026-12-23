/**
 * Page-side support for e2e/neck.spec.ts, loaded through the Vite dev server
 * (`import("/test/neck/support/mount.tsx")`): mounts the themed neck with
 * view-models built from a committed golden frame, never from a recomputed one.
 */
import type { ColorBy, FretboardFrame, FretEventId, FretWindow, Handedness, Key, MarkerVM, Orientation, StringVM } from "@gt/contracts";
import { bendGaugeVM, markerVMs, neckVM, stringVMs } from "@gt/viewmodels";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { prepare } from "../../../../cli/src/pipeline";
import "../../../src/design";
import { NeckView, neckSize, type NeckMode } from "../../../src/neck";
import { takeOver } from "../../support/takeover";

const goldens = import.meta.glob<string>("../../../../../packages/lens/test/frame/golden/*.json", { query: "?raw", import: "default" });
const sources = import.meta.glob<string>("../../../../../fixtures/*/source.atex", { query: "?raw", import: "default" });
const metas = import.meta.glob<string>("../../../../../fixtures/*/meta.json", { query: "?raw", import: "default" });

async function read(files: Record<string, () => Promise<string>>, suffix: string): Promise<string> {
  const load = Object.entries(files).find(([path]) => path.endsWith(suffix))?.[1];
  if (load === undefined) throw new Error(`no such file: ${suffix}`);
  return load();
}

export interface MountOptions {
  mode?: NeckMode;
  colorBy?: ColorBy;
  orientation?: Orientation;
  handedness?: Handedness;
  /** Fret window; the frame's camera when left out. */
  viewport?: FretWindow;
  /** Pixels along the neck. */
  length?: number;
  /** Pixels across a horizontal neck; left out, as high as its length holds it. */
  height?: number;
  /** Left out, the `prefers-reduced-motion` setting decides. */
  reducedMotion?: boolean;
  nowMs?: number;
  /** Changes with every seek: the neck then goes to its new window at once. */
  cut?: number;
}

export interface Mounted {
  markers: MarkerVM[];
  strings: StringVM[];
}

let root: Root | null = null;

export async function mountNeck(name: string, opts: MountOptions = {}): Promise<Mounted> {
  takeOver();
  const fixture = name.slice(0, name.lastIndexOf("@"));
  const frame = JSON.parse(await read(goldens, `/${name}.json`)) as FretboardFrame;
  const meta = JSON.parse(await read(metas, `/${fixture}/meta.json`)) as { track: number; key?: Key };
  const source = new TextEncoder().encode(await read(sources, `/${fixture}/source.atex`));
  const piece = prepare(source, `${fixture}.atex`, meta.track, meta.key);
  const instrument = piece.timeline.instrument;

  const { orientation = "horizontal", handedness = "right", viewport = frame.camera, length = 1180 } = opts;
  const neck = neckVM({ instrument, viewport, orientation, handedness });
  const settings = { depiction: "across", labels: "degree", colorBy: opts.colorBy ?? "finger" } as const;
  const markers = markerVMs(frame, neck, settings, { key: meta.key ?? piece.key, instrument });
  const strings = stringVMs(frame, neck, settings);
  const vibrato: FretEventId[] = frame.active.filter((a) => a.vibrato !== undefined).map((a) => a.eventId);

  if (root === null) {
    const host = document.createElement("div");
    host.className = "op";
    host.style.width = "max-content";
    document.body.style.margin = "0";
    document.body.replaceChildren(host);
    root = createRoot(host);
  }
  flushSync(() =>
    root?.render(
      <NeckView
        neck={neck}
        markers={markers}
        strings={strings}
        size={opts.height === undefined ? neckSize(neck, length) : { width: neckSize(neck, length).width, height: opts.height }}
        title={frame.title}
        mode={opts.mode ?? "play"}
        bends={frame.active.map(bendGaugeVM).filter((b) => b !== null)}
        vibrato={vibrato}
        nowMs={opts.nowMs}
        cut={opts.cut}
        reducedMotion={opts.reducedMotion}
      />,
    ),
  );
  return JSON.parse(JSON.stringify({ markers, strings })) as Mounted;
}
