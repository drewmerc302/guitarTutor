import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BendGaugeVM, FretEventId, FretboardFrame, Handedness, Instrument, Key, MarkerSettings, MarkerVM, NeckVM, Orientation, StringVM } from "@gt/contracts";
import { bendGaugeVM, markerVMs, neckVM, stringVMs } from "@gt/viewmodels";

const GOLDEN = fileURLToPath(new URL("../../../../../packages/lens/test/frame/golden/", import.meta.url));

/** Every committed golden frame, by name (`<fixture>@<tick>`). */
export const goldenNames = readdirSync(GOLDEN)
  .filter((f) => f.endsWith(".json"))
  .map((f) => f.slice(0, -".json".length))
  .sort();

const SIX: Instrument = { tuning: [64, 59, 55, 50, 45, 40], capo: 0, frets: 24 };
const SEVEN: Instrument = { tuning: [64, 59, 55, 50, 45, 40, 35], capo: 0, frets: 24 };
/** Only the spoken degree names depend on the key, and no test here reads those. */
const KEY: Key = { tonic: { letter: "B", accidental: 0 }, mode: "aeolian" };

export interface Scene {
  neck: NeckVM;
  markers: MarkerVM[];
  strings: StringVM[];
  bends: BendGaugeVM[];
  vibrato: FretEventId[];
  title: string;
}

export interface SceneOptions extends Partial<MarkerSettings> {
  orientation?: Orientation;
  handedness?: Handedness;
}

/** View-models of a golden frame. */
export function scene(name: string, { orientation = "horizontal", handedness = "right", ...settings }: SceneOptions = {}): Scene {
  const frame = JSON.parse(readFileSync(`${GOLDEN}${name}.json`, "utf8")) as FretboardFrame;
  const instrument = name.startsWith("seven-string") ? SEVEN : SIX;
  const neck = neckVM({ instrument, viewport: frame.camera, orientation, handedness });
  const all: MarkerSettings = { depiction: "across", labels: "degree", colorBy: "finger", ...settings };
  return {
    neck,
    markers: markerVMs(frame, neck, all, { key: KEY, instrument }),
    strings: stringVMs(frame, neck, all),
    bends: frame.active.map(bendGaugeVM).filter((b) => b !== null),
    vibrato: frame.active.filter((a) => a.vibrato !== undefined).map((a) => a.eventId),
    title: frame.title,
  };
}

/** A neck with nothing on it. */
export function bareNeck(strings: number, loFret: number, hiFret: number, orientation: Orientation = "horizontal", handedness: Handedness = "right", capo = 0): NeckVM {
  const tuning = [69, 64, 59, 55, 50, 45, 40, 35].slice(8 - strings);
  return neckVM({ instrument: { tuning, capo, frets: 24 }, viewport: { loFret, hiFret }, orientation, handedness });
}
