/**
 * The recorded electric piano, which only the band of the Jam page plays: a list and files of its own (`keys.json` and
 * `keys-*.wav` in public/samples), so that nobody else waits for them.
 */

import { decodeWav } from "./wav";

/** One recording: the note it sounds, the notes and velocities it is played for, and the piece of it that goes round while a key is held. */
export interface KeysEntry {
  file: string;
  /** The note it sounds. */
  midi: number;
  /** The lowest and the highest note it is played for. */
  notes: readonly [number, number];
  /** The softest and the hardest velocity it is played for, 1 to 127. */
  velocities: readonly [number, number];
  /** Start and end of the loop, in seconds. */
  loop: readonly [number, number];
}

/** public/samples/keys.json. */
export interface KeysManifest {
  version: 1;
  samples: KeysEntry[];
}

export type KeysSample = Omit<KeysEntry, "file"> & { buffer: AudioBuffer };

const FILE_NAME = /^keys-[a-z0-9-]+\.wav$/;

const pair = (value: unknown, from: number, to: number): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && value.every((v) => typeof v === "number" && v >= from && v <= to) && value[0] <= value[1];

/** Checks the shape of a parsed `keys.json`; throws on anything unexpected. */
export function checkKeys(value: unknown): KeysManifest {
  const m = value as Partial<KeysManifest> | null;
  if (m === null || typeof m !== "object" || m.version !== 1 || !Array.isArray(m.samples) || m.samples.length === 0) throw new Error("bad keys.json");
  for (const entry of m.samples as unknown[]) {
    const e = entry as Partial<KeysEntry> | null;
    if (e === null || typeof e !== "object" || typeof e.file !== "string" || !FILE_NAME.test(e.file)) throw new Error("bad entry in keys.json");
    if (!Number.isInteger(e.midi) || !pair(e.notes, 0, 127) || !pair(e.velocities, 1, 127) || !pair(e.loop, 0, 60)) throw new Error(`bad entry ${e.file} in keys.json`);
  }
  return m as KeysManifest;
}

/** Loads the electric piano for `ctx`. Rejects when a part of it cannot be had: there is no made sound in its place. */
export async function loadKeys(ctx: BaseAudioContext, get: (url: string) => Promise<Response> = (url) => fetch(url), base = `${import.meta.env.BASE_URL}samples/`): Promise<KeysSample[]> {
  const bytes = async (file: string): Promise<Response> => {
    const res = await get(`${base}${file}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${String(res.status)}`);
    return res;
  };
  const { samples } = checkKeys(await (await bytes("keys.json")).json());
  return Promise.all(
    samples.map(async ({ file, ...entry }) => {
      const wav = decodeWav(new Uint8Array(await (await bytes(file)).arrayBuffer()));
      if (wav === undefined) throw new Error(`${file}: not a 16-bit PCM WAV`);
      const buffer = ctx.createBuffer(1, Math.max(1, wav.data.length), wav.sampleRate);
      buffer.copyToChannel(wav.data, 0);
      return { ...entry, buffer };
    }),
  );
}

/** The recording for a note at a velocity: of those for the note the one whose velocities are nearest, and for a note past the keyboard the nearest one. */
export function keysSample<T extends Pick<KeysEntry, "notes" | "velocities">>(samples: readonly T[], midi: number, velocity: number): T | undefined {
  const off = ([from, to]: readonly [number, number], x: number): number => Math.max(from - x, x - to, 0);
  let best: T | undefined;
  let least = Infinity;
  for (const s of samples) {
    const distance = off(s.notes, midi) * 1000 + off(s.velocities, velocity);
    if (distance < least) [best, least] = [s, distance];
  }
  return best;
}
